/**
 * code.merge 工具定义 — 注释合并的 Agent 契约边界。
 *
 * handler 校验入参 → 委托 MergeService.merge() 或 MergeService.rollback() → 返回 ToolOutcome。
 * 写入目标经 resolveInSandboxAsync(forWrite=true) 校验（由 MergeService 内部完成）。
 * 异常映射：TOOL_INVALID_ARGS / NOT_FOUND / CONFIRMATION_TIMEOUT / WRITE_PERMISSION_DENIED /
 *          INSUFFICIENT_DISK_SPACE / TOOL_SECURITY_DENIED。
 * category=file（可逆写入），approvalMode=soft，risk=medium，idempotent=false，
 * timeoutMs=30000，maxResultChars=4000。
 * 服务持有者 setMergeService 由 runtime 装配时注入；handler 委托调用。
 */
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { MergeService } from '../../services/code-review/merge.service.js';
import type {
  MergeResult,
  MergeExecutionContext,
} from '../../services/code-review/types.js';
import { isAppError } from '../../utils/errors.js';

const OPERATIONS = ['merge', 'rollback'] as const;

/** 工具错误码 → ToolOutcome error 规格。 */
interface ErrorSpec {
  code: string;
  kind: ToolErrorKind;
  retryable: boolean;
}

const ERROR_MAP: Record<string, ErrorSpec> = {
  TOOL_INVALID_ARGS: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', retryable: false },
  TOOL_SECURITY_DENIED: { code: 'TOOL_SECURITY_DENIED', kind: 'security', retryable: false },
  LLM_UNAVAILABLE: { code: 'LLM_UNAVAILABLE', kind: 'upstream', retryable: true },
  TOOL_TIMEOUT: { code: 'TOOL_TIMEOUT', kind: 'timeout', retryable: true },
  LOGIC_UNINFERRABLE: { code: 'LOGIC_UNINFERRABLE', kind: 'invalid_args', retryable: false },
  FILE_MODIFIED_CONFLICT: { code: 'FILE_MODIFIED_CONFLICT', kind: 'invalid_args', retryable: false },
  NOT_FOUND: { code: 'NOT_FOUND', kind: 'not_found', retryable: false },
  CONFIRMATION_TIMEOUT: { code: 'CONFIRMATION_TIMEOUT', kind: 'timeout', retryable: false },
  WRITE_PERMISSION_DENIED: { code: 'WRITE_PERMISSION_DENIED', kind: 'security', retryable: false },
  INSUFFICIENT_DISK_SPACE: { code: 'INSUFFICIENT_DISK_SPACE', kind: 'internal', retryable: false },
};

/** 从服务异常提取工具错误码前缀，映射为 ToolOutcome。 */
function serviceErrorOutcome(err: unknown): ToolOutcome {
  const message = err instanceof Error ? err.message : String(err);
  const prefix = message.split(':')[0]?.trim() ?? '';
  const spec = ERROR_MAP[prefix];
  if (spec) {
    return {
      ok: false,
      summary: spec.code,
      error: { code: spec.code, kind: spec.kind, message, retryable: spec.retryable },
    };
  }
  if (isAppError(err)) {
    return {
      ok: false,
      summary: 'TOOL_INVALID_ARGS',
      error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false },
    };
  }
  return {
    ok: false,
    summary: 'TOOL_INTERNAL',
    error: { code: 'TOOL_INTERNAL', kind: 'internal', message: message.slice(0, 200), retryable: false },
  };
}

/** 服务持有者：由 runtime 装配时注入，handler 委托调用。 */
let mergeService: MergeService | undefined;

export function setMergeService(svc: MergeService): void {
  mergeService = svc;
}

export const codeMergeTool: ToolDefinition = {
  name: 'code.merge',
  wireName: 'code_merge',
  displayName: '注释合并',
  category: 'file',
  description:
    '将注释后代码原子写入原文件。须经开发者确认后调用，单文件要么全部注释行写入成功，要么全部不写入。可回滚。',
  inputSchema: {
    type: 'object',
    properties: {
      resultId: {
        type: 'string',
        description: '注释结果 ID（code.annotate 返回的 resultId）。',
        maxLength: 128,
      },
      operation: {
        type: 'string',
        enum: ['merge', 'rollback'],
        description: 'merge=执行合并写入；rollback=回滚到合并前状态。',
      },
    },
    required: ['resultId', 'operation'],
    additionalProperties: false,
  },
  timeoutMs: 30000,
  risk: 'medium',
  approvalMode: 'soft',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args, ctx): Promise<ToolOutcome> => {
    if (!mergeService) {
      return {
        ok: false,
        summary: 'TOOL_INTERNAL',
        error: { code: 'TOOL_INTERNAL', kind: 'internal', message: '合并服务未装配', retryable: false },
      };
    }
    // 入参校验
    const resultId = String(args.resultId ?? '');
    const operation = String(args.operation ?? '');
    if (!resultId || !OPERATIONS.includes(operation as (typeof OPERATIONS)[number])) {
      return {
        ok: false,
        summary: 'TOOL_INVALID_ARGS',
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: 'resultId 必填且 operation 须为 merge/rollback',
          retryable: false,
        },
      };
    }
    // 委托 MergeService（写入目标经 resolveInSandboxAsync(forWrite=true) 校验由服务内部完成）
    const execCtx: MergeExecutionContext = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    };
    try {
      const result: MergeResult =
        operation === 'rollback'
          ? await mergeService.rollback(resultId, execCtx)
          : await mergeService.merge(resultId, execCtx);
      return {
        ok: true,
        summary: `${operation === 'rollback' ? '回滚' : '合并'}完成：${result.status}`,
        data: {
          resultId: result.resultId,
          originalPath: result.originalPath,
          annotatedContent: result.annotatedContent,
          diff: result.diff,
          annotationCount: result.annotationCount,
          status: result.status,
          mergedAt: result.mergedAt ?? null,
          rolledBackAt: result.rolledBackAt ?? null,
        },
      };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};