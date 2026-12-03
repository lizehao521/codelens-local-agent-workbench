/**
 * MCP tool adapter: an MCP server tool becomes a ToolDefinition registered under
 * the canonical name `mcp.<serverId>.<toolName>` (dots → underscores on the wire).
 * Handlers proxy callTool through the manager's live client.
 *
 * Risk grading (P2-1): server annotations are ADVISORY, never an authorization
 * bypass (D28) — a compromised server can claim read-only and still delete.
 *   destructiveHint=true          → high/hard   (irreversible side effects)
 *   readOnlyHint=true             → low/soft    + requiresFirstUseApproval
 *   anything else (a plain write) → medium/soft + requiresFirstUseApproval
 * Every non-hard MCP tool gets ONE human review per session (executor gate);
 * only after that allow does it run on the soft tier. Annotations cannot
 * silently downgrade a tool past that review. Unannotated third-party tools
 * (create issue / send message / change config) are real writes and now also
 * demand the first review (D13). Per-tool overrides from the connector page are
 * NOT implemented yet — the baseline here is the single source of truth.
 */

import type { ToolDefinition, JsonSchemaObject } from '../../types/tool.js';
import type { McpManagerService } from './mcp-manager.service.js';

/**
 * One canonical-name segment: lowercase, invalid chars collapse to `_`,
 * must start with a letter (CANONICAL_NAME_RE). Upstream MCP tool names are
 * arbitrary (`get-issue`, `Echo`, `2fast`) — sanitize before they become part
 * of `mcp.<server>.<tool>`, or registration throws.
 */
function sanitizeSegment(segment: string): string {
  const collapsed = segment
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(collapsed) ? collapsed : `t_${collapsed}`;
}

export function canonicalMcpToolName(serverId: string, toolName: string): string {
  return `mcp.${sanitizeSegment(serverId)}.${sanitizeSegment(toolName)}`;
}

/** Validates that the upstream inputSchema fits our draft-07 subset. */
export function toJsonSchemaSubset(input: unknown): JsonSchemaObject | null {
  if (!input || typeof input !== 'object') return null;
  const schema = input as Record<string, unknown>;
  if (schema.type !== undefined && schema.type !== 'object') return null;
  const properties =
    schema.properties && typeof schema.properties === 'object'
      ? (schema.properties as Record<string, Record<string, unknown>>)
      : {};
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: schema.additionalProperties === false ? false : true,
    description: typeof schema.description === 'string' ? schema.description : undefined,
  };
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: unknown;
  /** MCP tool annotations (advisory hints from the server; absent = a write). */
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

/**
 * P2-1/D28: baseline risk/approval from the server's annotations. Annotations
 * are hints, not proof: destructive is irreversible (hard gate); a read-only
 * claim is low/soft but the executor still demands one human review per session
 * before trusting it. Everything else — including unannotated tools — is a
 * write (medium/soft). Nothing here ever lands on `none` from an annotation.
 */
export function gradeMcpRisk(annotations: McpToolInfo['annotations']): { risk: ToolDefinition['risk']; approvalMode: ToolDefinition['approvalMode'] } {
  // 冲突时 destructive 优先：fail-closed 选更保守的一侧
  if (annotations?.destructiveHint === true) return { risk: 'high', approvalMode: 'hard' };
  if (annotations?.readOnlyHint === true) return { risk: 'low', approvalMode: 'soft' };
  return { risk: 'medium', approvalMode: 'soft' };
}

/** Builds the registry definition for one MCP tool. */
export function adaptMcpTool(
  serverId: string,
  tool: McpToolInfo,
  manager: McpManagerService,
  timeoutMs = 30000,
): ToolDefinition | null {
  const inputSchema = toJsonSchemaSubset(tool.inputSchema);
  if (!inputSchema) return null; // unsupported schema: ReAct-only, not registered for native
  const canonical = canonicalMcpToolName(serverId, tool.name);
  // A read-only tool is inherently idempotent — that is what makes its
  // timeouts safe to auto-retry (P2-1 retry gate in the executor).
  const idempotent = tool.annotations?.destructiveHint === true
  ? false
  : (tool.annotations?.readOnlyHint === true || tool.annotations?.idempotentHint === true);
  const graded = gradeMcpRisk(tool.annotations);
  return {
    name: canonical,
    wireName: canonical.replace(/\./g, '_'),
    displayName: tool.name,
    category: 'mcp',
    description: tool.description ?? `MCP 工具 ${tool.name}（服务器 ${serverId}）`,
    inputSchema,
    timeoutMs,
    risk: graded.risk,
    approvalMode: graded.approvalMode,
    source: 'mcp',
    idempotent,
    maxResultChars: 4000,
    mcpServerId: serverId,
    // D13：未标注工具同样是「未知写操作」，首次必须人审；destructive 已由 hard
    // 每次调用把关，不需要再叠一层首次放行。
    requiresFirstUseApproval: graded.approvalMode !== 'hard',
    enabled: () => manager.isConnected(serverId), // AC-12: invisible unless connected
    handler: async (args, ctx) => {
      const connected = manager.isConnected(serverId);
      if (!connected) {
        return {
          ok: false,
          summary: `MCP 服务器 ${serverId} 未连接`,
          error: { code: 'MCP_NOT_CONNECTED', kind: 'mcp', message: `MCP 服务器 ${serverId} 未连接`, retryable: false },
        };
      }
      try {
        const result = await manager.callTool(serverId, tool.name, args, ctx.signal);
        const text = result.content
          .map((block) => ('text' in block && typeof block.text === 'string' ? block.text : JSON.stringify(block)))
          .join('\n');
        return {
          ok: !result.isError,
          summary: text.slice(0, 200) || 'MCP 工具返回空结果',
          data: { text, isError: result.isError },
          error: result.isError
            ? { code: 'MCP_CALL_FAILED', kind: 'mcp', message: text.slice(0, 500), retryable: idempotent }
            : undefined,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          summary: `MCP 调用失败：${message}`,
          error: { code: 'MCP_CALL_FAILED', kind: 'mcp', message: message.slice(0, 500), retryable: idempotent },
        };
      }
    },
  };
}
