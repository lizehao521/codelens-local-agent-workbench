/**
 * D28 regression: an MCP server's `readOnlyHint` is advisory, never a silent
 * approval bypass. The first call per session must be human-reviewed even
 * though the graded tier is `soft`; the allow then covers the rest of the
 * session. Built-in soft tools keep their existing auto-run semantics.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolExecutor } from '../src/services/tools/executor.service.js';
import { adaptMcpTool } from '../src/services/mcp/mcp-tool-adapter.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';
import type { ApprovalService } from '../src/services/agent/approval.service.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';
import type { RiskVerdict, ToolDefinition } from '../src/types/tool.js';
import { argsDigest } from '../src/utils/digest.js';

let sandboxRoot: string;
beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-mcp-gate-'));
});
afterEach(() => {
  try {
    rmSync(sandboxRoot, { recursive: true, force: true });
  } catch {
    // 清理是 best-effort，不影响用例结论
  }
});

function mcpReadOnly(): ToolDefinition {
  return {
    name: 'mcp.srv.search',
    wireName: 'mcp_srv_search',
    displayName: 'search',
    category: 'mcp',
    description: 'test MCP read-only tool',
    inputSchema: { type: 'object' },
    handler: async () => ({ ok: true, summary: 'ok', data: { hit: 1 } }),
    timeoutMs: 5000,
    risk: 'low',
    approvalMode: 'soft',
    enabled: () => true,
    source: 'mcp',
    idempotent: true,
    maxResultChars: 4000,
    requiresFirstUseApproval: true,
  };
}

function mcpUnannotated(): ToolDefinition {
  return {
    ...mcpReadOnly(),
    name: 'mcp.srv.write_file',
    wireName: 'mcp_srv_write_file',
    displayName: 'write_file',
    risk: 'medium',
    approvalMode: 'soft',
    idempotent: false,
    requiresFirstUseApproval: true,
  };
}

function builtinSoft(): ToolDefinition {
  return {
    ...mcpReadOnly(),
    name: 'builtin.write',
    wireName: 'builtin_write',
    category: 'compute',
    source: 'builtin',
    requiresFirstUseApproval: undefined,
  };
}

function row(callId: string, toolName: string): ToolCallRow {
  return {
    id: `tc_${callId}`,
    session_id: 'sess_1',
    message_id: 'msg_1',
    call_id: callId,
    tool_name: toolName,
    tool_wire_name: toolName.replace(/\./g, '_'),
    display_name: toolName,
    category: 'mcp',
    source: 'mcp',
    risk: 'low',
    approval_mode: 'soft',
    channel: 'native',
    iteration: 1,
    args_json: '{}',
    args_digest: argsDigest({}),
    status: 'pending',
    error_kind: null,
    error_msg: null,
    result_ref: null,
    result_summary: null,
    truncated: 0,
    started_at: null,
    finished_at: null,
    duration_ms: null,
    created_at: Date.now(),
  } as unknown as ToolCallRow;
}

function harness(decision: 'allow_once' | 'reject' = 'allow_once') {
  const rows: ToolCallRow[] = [];
  const grants = new Set<string>();
  const events: Array<{ name: string; data: any }> = [];
  let approvalCalls = 0;
  let executed = 0;
  const approvals = {
    hasSessionGrant: (s: string, t: string, d: string) => grants.has(`${s}:${t}:${d}`),
    addSessionGrant: (s: string, t: string, d: string) => {
      grants.add(`${s}:${t}:${d}`);
    },
    requestApproval: async () => {
      approvalCalls += 1;
      return decision;
    },
  };
  const toolCalls = {
    listBySession: () => rows,
    markRunning: () => undefined,
    markFinished: (id: string, patch: Partial<ToolCallRow>) => {
      const target = rows.find((r) => r.id === id);
      if (target) Object.assign(target, patch);
    },
  };
  const executor = new ToolExecutor({
    toolCalls: toolCalls as never,
    toolResults: { insert: (fields: Record<string, unknown>) => ({ id: 'tr_1', created_at: Date.now(), ...fields }) } as never,
    approvals: approvals as unknown as ApprovalService,
    sse: { emit: (name: string, data: unknown) => events.push({ name, data }) } as unknown as SseWriter,
    sandboxRoot,
    canRetry: () => false,
    onRetryConsumed: () => undefined,
  });
  const run = async (definition: ToolDefinition, toolCall: ToolCallRow, verdict: RiskVerdict) => {
    const counting: ToolDefinition = {
      ...definition,
      handler: async (args, ctx) => {
        executed += 1;
        return definition.handler(args, ctx);
      },
    };
    rows.push(toolCall);
    const out = await executor.executeBatch([
      { toolCall, definition: counting, args: {}, digest: argsDigest({}), verdict, channel: 'native', iteration: 1 },
    ]);
    return out.get(toolCall.call_id) ?? null;
  };
  return { run, approvalCalls: () => approvalCalls, executed: () => executed, events };
}

describe('D28 MCP readOnlyHint first-use approval', () => {
  it('任何注解组合都不会把审批档降到 none', () => {
    const stub = { isConnected: () => true } as never;
    const combos = [
      {},
      { readOnlyHint: true },
      { destructiveHint: true },
      { readOnlyHint: true, destructiveHint: true },
      { idempotentHint: true },
      { readOnlyHint: false },
    ];
    for (const annotations of combos) {
      const def = adaptMcpTool('srv', { name: 't', inputSchema: { type: 'object', properties: {} }, annotations }, stub)!;
      expect(def.approvalMode, JSON.stringify(annotations)).not.toBe('none');
    }
  });
  it('首次调用必须弹出人审，即便分级是 low/soft', async () => {
    const h = harness('allow_once');
    const outcome = await h.run(mcpReadOnly(), row('c1', 'mcp.srv.search'), { risk: 'low', approvalMode: 'soft' });
    expect(outcome?.status).toBe('success');
    expect(h.approvalCalls()).toBe(1);
    expect(h.executed()).toBe(1);
  });

  it('会话内授权后，第二次调用不再打断', async () => {
    const h = harness('allow_once');
    const def = mcpReadOnly();
    await h.run(def, row('c1', 'mcp.srv.search'), { risk: 'low', approvalMode: 'soft' });
    await h.run(def, row('c2', 'mcp.srv.search'), { risk: 'low', approvalMode: 'soft' });
    expect(h.approvalCalls()).toBe(1);
    expect(h.executed()).toBe(2);
  });

  it('拒绝后不执行，也不会登记会话放行', async () => {
    const h = harness('reject');
    const outcome = await h.run(mcpReadOnly(), row('c1', 'mcp.srv.search'), { risk: 'low', approvalMode: 'soft' });
    expect(outcome?.status).toBe('rejected');
    expect(h.executed()).toBe(0);
    await h.run(mcpReadOnly(), row('c2', 'mcp.srv.search'), { risk: 'low', approvalMode: 'soft' });
    expect(h.approvalCalls()).toBe(2);
    expect(h.executed()).toBe(0);
  });

  it('未标注 MCP 工具（medium/soft）同样首次必审，会话内复用（D13）', async () => {
    const h = harness('allow_once');
    const def = mcpUnannotated();
    await h.run(def, row('c1', 'mcp.srv.write_file'), { risk: 'medium', approvalMode: 'soft' });
    await h.run(def, row('c2', 'mcp.srv.write_file'), { risk: 'medium', approvalMode: 'soft' });
    expect(h.approvalCalls()).toBe(1);
    expect(h.executed()).toBe(2);
  });

  it('内置 soft 工具仍按原语义自动执行（无回归）', async () => {
    const h = harness('allow_once');
    const outcome = await h.run(builtinSoft(), row('c1', 'builtin.write'), { risk: 'medium', approvalMode: 'soft' });
    expect(outcome?.status).toBe('success');
    expect(h.approvalCalls()).toBe(0);
    expect(h.executed()).toBe(1);
  });
});
