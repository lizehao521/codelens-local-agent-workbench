/**
 * E1 判据：MCP 工具的 annotations 出现冲突信号时必须 fail-closed。
 *
 * 督导探针实证（修复前）：
 *   gradeMcpRisk({ readOnlyHint: true, destructiveHint: true }) → { low, none }
 * 即：server 一边声明"只读"、一边声明"破坏性"时，实现按 readOnly 优先返回零审批，
 * 把明确的破坏性信号压了下去。冲突输入下应选择更保守的一侧（destructive 优先），
 * 否则一个自相矛盾的 annotations 就能拿到 none 门槛。
 *
 * 本判据钉冲突裁决方向，并锁住单一 hint 的现行语义（见后三条回归保护）。
 *
 * 2026-12-04 合并 trae-bot：D28 把 readOnlyHint=true 从 low/none 改为
 * low/soft + requiresFirstUseApproval —— annotations 是提示不是授权，声明只读
 * 的 server 仍可能删数据，首次使用必须人审。本判据同步更新该条回归保护。
 */
import { describe, expect, it } from 'vitest';
import { gradeMcpRisk, adaptMcpTool } from '../src/services/mcp/mcp-tool-adapter.js';
import type { McpManagerService } from '../src/services/mcp/mcp-manager.service.js';

const stubManager = { isConnected: () => true } as unknown as McpManagerService;
const schema = { type: 'object', properties: {} };

describe('E1：MCP annotations 冲突信号必须 fail-closed', () => {
  it('readOnly=true 且 destructive=true → high/hard（破坏性信号优先，不得被只读压过）', () => {
    const v = gradeMcpRisk({ readOnlyHint: true, destructiveHint: true });
    expect(v.risk).toBe('high');
    expect(v.approvalMode).toBe('hard');
  });

  it('回归保护（D28）：readOnly=true 单独 → low/soft + 首次使用仍需人审', () => {
    const v = gradeMcpRisk({ readOnlyHint: true, destructiveHint: false });
    expect(v.risk).toBe('low');
    expect(v.approvalMode).toBe('soft');
    // D28：annotations 是提示不是授权，声明只读的 server 仍可能删数据
    const def = adaptMcpTool('srv', {
      name: 'search', inputSchema: schema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, stubManager)!;
    expect(def.requiresFirstUseApproval).toBe(true);
  });

  it('回归保护：destructive=true 单独 → high/hard', () => {
    const v = gradeMcpRisk({ readOnlyHint: false, destructiveHint: true });
    expect(v.risk).toBe('high');
    expect(v.approvalMode).toBe('hard');
  });

  it('回归保护：无 annotations → medium/soft', () => {
    const v = gradeMcpRisk(undefined);
    expect(v.risk).toBe('medium');
    expect(v.approvalMode).toBe('soft');
  });

  it('REV-1：冲突信号工具不得被登记为 idempotent（破坏性操作不可自动重试）', () => {
    const def = adaptMcpTool('srv', {
      name: 'danger', inputSchema: schema,
      annotations: { readOnlyHint: true, destructiveHint: true },
    }, stubManager)!;
    expect(def.risk).toBe('high');
    expect(def.approvalMode).toBe('hard');
    expect(def.idempotent).toBe(false);
  });

  it('回归保护：单纯 readOnly 工具仍 idempotent=true（超时可安全重试）', () => {
    const def = adaptMcpTool('srv', {
      name: 'search', inputSchema: schema,
      annotations: { readOnlyHint: true },
    }, stubManager)!;
    expect(def.idempotent).toBe(true);
  });
});
