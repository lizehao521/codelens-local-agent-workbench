/**
 * merge.adapt 工具定义 — 适配合并的 Agent 契约边界。
 *
 * handler 校验入参（adaptPlanId/confirm）→ 委托 AdaptMergeService.merge() 或 rollback()
 * → 返回 ToolOutcome。写入目标经 resolveInSandboxAsync(forWrite=true) + git 执行面拒绝。
 * category=write、approvalMode=hard（不可逆）、risk 分级。
 * 服务持有者 setMergeAdaptService 由 runtime 装配时注入；handler 委托调用。
 * 异常映射：NOT_FOUND / INVALID_STATE / CONFIRMATION_TIMEOUT / WRITE_PERMISSION_DENIED / INSUFFICIENT_DISK_SPACE。
 */
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { AdaptMergeService } from '../../services/fullstack-adapt/adapt-merge.service.js';
import type { AdaptMergeResult, MergeExecutionContext } from '../../services/fullstack-adapt/types.js';
import { isAppError } from '../../utils/errors.js';

const OPERATIONS = ['merge', 'rollback'] as const;

interface ErrorSpec { code: string; kind: ToolErrorKind; retryable: boolean; }

const ERROR_MAP: Record<string, ErrorSpec> = {
  TOOL_INVALID_ARGS: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', retryable: false },
  TOOL_SECURITY_DENIED: { code: 'TOOL_SECURITY_DENIED', kind: 'security', retryable: false },
  NOT_FOUND: { code: 'NOT_FOUND', kind: 'not_found', retryable: false },
  INVALID_STATE: { code: 'INVALID_STATE', kind: 'invalid_args', retryable: false },
  CONFIRMATION_TIMEOUT: { code: 'CONFIRMATION_TIMEOUT', kind: 'timeout', retryable: false },
  WRITE_PERMISSION_DENIED: { code: 'WRITE_PERMISSION_DENIED', kind: 'security', retryable: false },
  INSUFFICIENT_DISK_SPACE: { code: 'INSUFFICIENT_DISK_SPACE', kind: 'internal', retryable: false },
};

function serviceErrorOutcome(err: unknown): ToolOutcome {
  const message = err instanceof Error ? err.message : String(err);
  const prefix = message.split(':')[0]?.trim() ?? '';
  const spec = ERROR_MAP[prefix];
  if (spec) return { ok: false, summary: spec.code, error: { code: spec.code, kind: spec.kind, message, retryable: spec.retryable } };
  if (isAppError(err)) return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false } };
  return { ok: false, summary: 'TOOL_INTERNAL', error: { code: 'TOOL_INTERNAL', kind: 'internal', message: message.slice(0, 200), retryable: false } };
}

let mergeAdaptService: AdaptMergeService | undefined;

export function setMergeAdaptService(svc: AdaptMergeService): void {
  mergeAdaptService = svc;
}

export const mergeAdaptTool: ToolDefinition = {
  name: 'merge.adapt',
  wireName: 'merge_adapt',
  displayName: '适配合并',
  category: 'file',
  description: '将适配合并原子写入原工程。须经开发者确认后调用，多文件原子写入，失败回滚。可回滚到合并前状态。',
  inputSchema: {
    type: 'object',
    properties: {
      adaptPlanId: { type: 'string', description: '适配方案 ID（fullstack.adapt 返回的 planId）。', maxLength: 128 },
      confirm: { type: 'boolean', description: 'true=执行合并写入；false/缺省=拒绝（须显式确认）。' },
      operation: { type: 'string', enum: ['merge', 'rollback'], description: 'merge=执行合并写入；rollback=回滚到合并前状态。缺省=merge。' },
    },
    required: ['adaptPlanId'],
    additionalProperties: false,
  },
  timeoutMs: 30000,
  risk: 'high',
  approvalMode: 'hard',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args, ctx): Promise<ToolOutcome> => {
    if (!mergeAdaptService) {
      return { ok: false, summary: 'TOOL_INTERNAL', error: { code: 'TOOL_INTERNAL', kind: 'internal', message: '适配合并服务未装配', retryable: false } };
    }
    const adaptPlanId = String(args.adaptPlanId ?? '');
    const operation = String(args.operation ?? 'merge');
    if (!adaptPlanId || !OPERATIONS.includes(operation as (typeof OPERATIONS)[number])) {
      return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'adaptPlanId 必填且 operation 须为 merge/rollback', retryable: false } };
    }
    const confirm = args.confirm === true;
    const execCtx: MergeExecutionContext = { sandboxRoot: ctx.sandboxRoot, allowedDirs: ctx.allowedDirs, signal: ctx.signal, reportProgress: ctx.reportProgress };
    try {
      const result: AdaptMergeResult = operation === 'rollback'
        ? await mergeAdaptService.rollback(adaptPlanId, execCtx)
        : await mergeAdaptService.merge({ adaptPlanId, confirm }, execCtx);
      return { ok: true, summary: `${operation === 'rollback' ? '回滚' : '合并'}完成：${result.mergeStatus}`, data: { mergeId: result.mergeId, planId: result.planId, projectPath: result.projectPath, diffView: result.diffView, changeCount: result.changeCount, mergeStatus: result.mergeStatus, mergedAt: result.mergedAt ?? null, rolledBackAt: result.rolledBackAt ?? null } };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};