/**
 * code.annotate 工具定义 — 逻辑注释生成的 Agent 契约边界。
 *
 * handler 校验入参 → 路径校验（resolveInSandboxAsync）→ 委托 AnnotateService.annotate() → 返回 ToolOutcome。
 * 异常映射：TOOL_INVALID_ARGS / TOOL_SECURITY_DENIED / LOGIC_UNINFERRABLE / FILE_MODIFIED_CONFLICT / LLM_UNAVAILABLE。
 * category=compute（只读，不写文件），approvalMode=none，idempotent=true，timeoutMs=300000，maxResultChars=8000。
 * 服务持有者 setAnnotateService 由 runtime 装配时注入；handler 委托调用。
 */
import { resolveInSandboxAsync } from './path-jail.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { AnnotateService } from '../../services/code-review/annotate.service.js';
import type {
  AnnotateRequest,
  AnnotationResult,
  AnnotateExecutionContext,
} from '../../services/code-review/types.js';
import { isAppError } from '../../utils/errors.js';

const GRANULARITIES = ['文件级', '目录级', '全栈级'] as const;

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

/** 构建对抗配置：enabled 非 true 时返回 null。 */
function buildAdversarial(raw: unknown): AnnotateRequest['adversarial'] {
  if (!raw || typeof raw !== 'object') return null;
  const adv = raw as { enabled?: unknown; rounds?: unknown; disputeThreshold?: unknown };
  if (adv.enabled !== true) return null;
  const rounds = Number(adv.rounds ?? 3);
  const disputeThreshold = Number(adv.disputeThreshold ?? 20);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) return null;
  if (!Number.isInteger(disputeThreshold) || disputeThreshold < 1 || disputeThreshold > 100) return null;
  return { enabled: true, rounds, disputeThreshold };
}

/** 服务持有者：由 runtime 装配时注入，handler 委托调用。 */
let annotateService: AnnotateService | undefined;

export function setAnnotateService(svc: AnnotateService): void {
  annotateService = svc;
}

export const codeAnnotateTool: ToolDefinition = {
  name: 'code.annotate',
  wireName: 'code_annotate',
  displayName: '逻辑注释生成',
  category: 'compute',
  description:
    '为全栈源码生成行级逻辑注释（简体中文）。LLM 推断业务逻辑意图，注释插入在被注释代码行之前。只读，不写入文件系统。',
  inputSchema: {
    type: 'object',
    properties: {
      scope: {
        type: 'string',
        description: '注释范围：文件路径/目录路径/"全栈"。',
        maxLength: 1024,
      },
      granularity: {
        type: 'string',
        enum: ['文件级', '目录级', '全栈级'],
      },
      language: {
        type: 'string',
        description: '注释语言。缺省 zh-CN（简体中文）。',
        maxLength: 16,
      },
      adversarial: {
        type: 'object',
        description: '对抗模式配置。启用后注释结果须经对抗校验。',
        properties: {
          enabled: { type: 'boolean' },
          rounds: { type: 'number', minimum: 1, maximum: 10 },
          disputeThreshold: { type: 'number', minimum: 1, maximum: 100 },
        },
        additionalProperties: false,
      },
    },
    required: ['scope', 'granularity'],
    additionalProperties: false,
  },
  timeoutMs: 300000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 8000,
  enabled: () => true,
  handler: async (args, ctx): Promise<ToolOutcome> => {
    if (!annotateService) {
      return {
        ok: false,
        summary: 'LLM_UNAVAILABLE',
        error: { code: 'LLM_UNAVAILABLE', kind: 'upstream', message: '注释服务未装配', retryable: false },
      };
    }
    // 入参校验
    const scope = String(args.scope ?? '');
    const granularity = String(args.granularity ?? '');
    if (!scope || !GRANULARITIES.includes(granularity as (typeof GRANULARITIES)[number])) {
      return {
        ok: false,
        summary: 'TOOL_INVALID_ARGS',
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: 'scope/granularity 必填且 granularity 须为 文件级/目录级/全栈级',
          retryable: false,
        },
      };
    }
    const language = String(args.language ?? 'zh-CN');
    const adversarial = buildAdversarial(args.adversarial);
    // 对抗参数校验
    if (args.adversarial && typeof args.adversarial === 'object') {
      const adv = args.adversarial as { enabled?: unknown; rounds?: unknown; disputeThreshold?: unknown };
      if (adv.enabled === true && adversarial === null) {
        return {
          ok: false,
          summary: 'TOOL_INVALID_ARGS',
          error: {
            code: 'TOOL_INVALID_ARGS',
            kind: 'invalid_args',
            message: 'adversarial rounds 须为 1-10 整数，disputeThreshold 须为 1-100 整数',
            retryable: false,
          },
        };
      }
    }
    // 路径校验：scope 经 resolveInSandboxAsync（只读 forWrite=false）
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, scope, false, undefined, ctx.allowedDirs);
    if (!jail.ok) {
      return {
        ok: false,
        summary: 'TOOL_SECURITY_DENIED',
        error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false },
      };
    }
    // 委托 AnnotateService.annotate()
    const request: AnnotateRequest = {
      scope,
      granularity: granularity as AnnotateRequest['granularity'],
      language,
      adversarial,
    };
    const execCtx: AnnotateExecutionContext = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    };
    try {
      const result: AnnotationResult = await annotateService.annotate(request, execCtx);
      return {
        ok: true,
        summary: `注释完成：${result.annotationCount} 条注释`,
        data: {
          resultId: result.resultId,
          originalPath: result.originalPath,
          annotatedContent: result.annotatedContent,
          diff: result.diff,
          annotationCount: result.annotationCount,
          status: result.status,
          confirmedBy: result.confirmedBy,
          uninferrableLines: result.uninferrableLines,
        },
      };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};