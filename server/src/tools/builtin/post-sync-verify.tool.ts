/**
 * post.sync.verify 工具定义 — 仓库同步结果验证的 Agent 契约边界。
 *
 * handler 校验入参（reportPath/range）→ 路径校验（resolveInSandboxAsync 只读）
 * → 委托 VerifyService.verify() → 返回 ToolOutcome。
 * category=compute、approvalMode=none、idempotent=true、timeoutMs=60000、maxResultChars=12000。
 * 服务持有者 setPostSyncVerifyService 由 runtime 装配时注入；handler 委托调用。
 * 异常映射：TOOL_INVALID_ARGS / TOOL_SECURITY_DENIED / LLM_UNAVAILABLE / REPORT_NOT_FOUND /
 *   REPORT_PARSE_FAILED / VERIFY_TIMEOUT。
 */

import { resolveInSandboxAsync } from './path-jail.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { VerifyService } from '../../services/post-sync-verify/verify.service.js';
import type { VerifyRequest, VerifyResult, VerifyRange } from '../../services/post-sync-verify/types.js';
import { isAppError } from '../../utils/errors.js';

/** 工具错误码 → ToolOutcome error 规格。 */
interface ErrorSpec {
  code: string;
  kind: ToolErrorKind;
  retryable: boolean;
}

const ERROR_MAP: Record<string, ErrorSpec> = {
  TOOL_INVALID_ARGS: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', retryable: false },
  TOOL_SECURITY_DENIED: { code: 'TOOL_SECURITY_DENIED', kind: 'security', retryable: false },
  LLM_UNAVAILABLE: { code: 'LLM_UNAVAILABLE', kind: 'upstream', retryable: false },
  TOOL_TIMEOUT: { code: 'TOOL_TIMEOUT', kind: 'timeout', retryable: true },
  REPORT_NOT_FOUND: { code: 'REPORT_NOT_FOUND', kind: 'not_found', retryable: false },
  REPORT_PARSE_FAILED: { code: 'REPORT_PARSE_FAILED', kind: 'invalid_args', retryable: false },
  VERIFY_TIMEOUT: { code: 'VERIFY_TIMEOUT', kind: 'timeout', retryable: true },
};

/** 从服务异常提取工具错误码前缀，映射为 ToolOutcome。 */
function serviceErrorOutcome(err: unknown): ToolOutcome {
  const message = err instanceof Error ? err.message : String(err);
  const prefix = message.split(':')[0]?.trim() ?? '';
  const spec = ERROR_MAP[prefix];
  if (spec) {
    return { ok: false, summary: spec.code, error: { code: spec.code, kind: spec.kind, message, retryable: spec.retryable } };
  }
  if (isAppError(err)) {
    return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false } };
  }
  return { ok: false, summary: 'TOOL_INTERNAL', error: { code: 'TOOL_INTERNAL', kind: 'internal', message: message.slice(0, 200), retryable: false } };
}

/** 合法 range 值。 */
const RANGES: readonly VerifyRange[] = ['全部', '已完成', '未完成'];

/** 服务持有者：由 runtime 装配时注入，handler 委托调用。 */
let verifyService: VerifyService | undefined;

export function setPostSyncVerifyService(svc: VerifyService): void {
  verifyService = svc;
}

export const postSyncVerifyTool: ToolDefinition = {
  name: 'post.sync.verify',
  wireName: 'post_sync_verify',
  displayName: '仓库同步结果验证',
  category: 'compute',
  description:
    '对仓库同步结果报告中的已完成事项与未完成事项进行验证确认与状态追踪，输出验证文本文档。只读，不修改任何文件。',
  inputSchema: {
    type: 'object',
    properties: {
      reportPath: {
        type: 'string',
        description: '同步结果报告文件路径（沙箱相对路径或授权目录绝对路径）。缺省默认 codelens-sync-and-status-report.md。',
        maxLength: 1024,
      },
      range: {
        type: 'string',
        enum: ['全部', '已完成', '未完成'],
        description: '验证范围。缺省"全部"。',
      },
    },
    additionalProperties: false,
  },
  timeoutMs: 60000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 12000,
  enabled: () => true,
  handler: async (args, ctx): Promise<ToolOutcome> => {
    if (!verifyService) {
      return { ok: false, summary: 'LLM_UNAVAILABLE', error: { code: 'LLM_UNAVAILABLE', kind: 'upstream', message: '验证服务未装配', retryable: false } };
    }
    const reportPath = String(args.reportPath ?? 'codelens-sync-and-status-report.md');
    const rangeRaw = String(args.range ?? '全部');
    const range: VerifyRange = RANGES.includes(rangeRaw as VerifyRange) ? (rangeRaw as VerifyRange) : '全部';

    // 路径校验（只读 forWrite=false）
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, reportPath, false, undefined, ctx.allowedDirs);
    if (!jail.ok) {
      return { ok: false, summary: 'TOOL_SECURITY_DENIED', error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false } };
    }

    const request: VerifyRequest = { reportPath, range };
    const execCtx = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    };
    try {
      const result: VerifyResult = await verifyService.verify(request, execCtx);
      return {
        ok: true,
        summary: `验证完成：${result.range}，已完成 ${result.completedRecords.length} 项，追踪 ${result.trackingRecords.length} 项`,
        data: {
          verifyId: result.verifyId,
          verifiedAt: result.verifiedAt,
          range: result.range,
          document: result.document,
          completedCount: result.completedRecords.length,
          trackingCount: result.trackingRecords.length,
        },
      };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};