/**
 * code.review 工具定义 — 代码质量审查的 Agent 契约边界。
 *
 * handler 校验入参 → 路径校验（resolveInSandboxAsync）→ 委托 ReviewService.review() → 返回 ToolOutcome。
 * 异常映射：TOOL_INVALID_ARGS / TOOL_SECURITY_DENIED / LLM_UNAVAILABLE / TOOL_TIMEOUT。
 * category=compute（只读），approvalMode=none，idempotent=true，timeoutMs=300000，maxResultChars=8000。
 * 服务持有者 setReviewService 由 runtime 装配时注入；handler 委托调用。
 */
import { resolveInSandboxAsync } from './path-jail.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { ReviewService } from '../../services/code-review/review.service.js';
import type { ReviewDimension, Severity } from '../../services/code-review/config.js';
import type {
  ReviewRequest,
  ReviewResult,
  ReviewExecutionContext,
} from '../../services/code-review/types.js';
import { isAppError } from '../../utils/errors.js';

const DIMENSIONS = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'] as const;
const GRANULARITIES = ['文件级', '目录级', '全栈级'] as const;
const SEVERITIES = ['阻塞', '重要', '建议'] as const;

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
  // 非前缀型 AppError（VALIDATION_ERROR 等）→ 归入 invalid_args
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

/** 构建维度开关：缺省全开，显式值覆盖。 */
function buildDimensions(raw: unknown): Record<ReviewDimension, boolean> {
  const out: Record<ReviewDimension, boolean> = {
    语法正确性: true,
    类型安全: true,
    代码风格: true,
    安全模式: true,
    死代码: true,
    圈复杂度: true,
  };
  if (raw && typeof raw === 'object') {
    const obj = raw as Partial<Record<ReviewDimension, boolean>>;
    for (const d of DIMENSIONS) {
      if (typeof obj[d] === 'boolean') out[d] = obj[d]!;
    }
  }
  return out;
}

/** 构建对抗配置：enabled 非 true 时返回 null。 */
function buildAdversarial(raw: unknown): ReviewRequest['adversarial'] {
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
let reviewService: ReviewService | undefined;

export function setReviewService(svc: ReviewService): void {
  reviewService = svc;
}

export const codeReviewTool: ToolDefinition = {
  name: 'code.review',
  wireName: 'code_review',
  displayName: '代码质量审查',
  category: 'compute',
  description:
    '全栈源码多维度质量审查。支持六维度（语法正确性/类型安全/代码风格/安全模式/死代码/圈复杂度），可选对抗模式多智能体校验。只读，不修改源码。',
  inputSchema: {
    type: 'object',
    properties: {
      scope: {
        type: 'string',
        description: '审查范围：文件路径/目录路径/"全栈"。沙箱相对路径或授权目录内绝对路径。',
        maxLength: 1024,
      },
      granularity: {
        type: 'string',
        enum: ['文件级', '目录级', '全栈级'],
        description: '审查粒度。全栈级时 scope 可为"全栈"。',
      },
      dimensions: {
        type: 'object',
        description: '六维度开关。缺省全开。',
        properties: {
          语法正确性: { type: 'boolean' },
          类型安全: { type: 'boolean' },
          代码风格: { type: 'boolean' },
          安全模式: { type: 'boolean' },
          死代码: { type: 'boolean' },
          圈复杂度: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      severityThreshold: {
        type: 'string',
        enum: ['阻塞', '重要', '建议'],
        description: '严重级别阈值。低于阈值的问题不报告。缺省"建议"。',
      },
      adversarial: {
        type: 'object',
        description: '对抗模式配置。缺省 = 非对抗（纯静态分析）。',
        properties: {
          enabled: { type: 'boolean' },
          rounds: { type: 'number', minimum: 1, maximum: 10, description: '对抗轮次上限，默认 3' },
          disputeThreshold: { type: 'number', minimum: 1, maximum: 100, description: '争议焦点阈值，默认 20' },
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
    if (!reviewService) {
      return {
        ok: false,
        summary: 'LLM_UNAVAILABLE',
        error: { code: 'LLM_UNAVAILABLE', kind: 'upstream', message: '审查服务未装配', retryable: false },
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
    const severityRaw = String(args.severityThreshold ?? '建议');
    const severityThreshold: Severity = SEVERITIES.includes(severityRaw as Severity) ? (severityRaw as Severity) : '建议';
    const dimensions = buildDimensions(args.dimensions);
    const adversarial = buildAdversarial(args.adversarial);
    // 对抗参数校验（buildAdversarial 返回 null 可能是禁用或非法值，此处区分）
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
    // 委托 ReviewService.review()
    const request: ReviewRequest = {
      scope,
      granularity: granularity as ReviewRequest['granularity'],
      dimensions,
      severityThreshold,
      adversarial,
    };
    const execCtx: ReviewExecutionContext = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
      reportProgress: ctx.reportProgress,
    };
    try {
      const result: ReviewResult = await reviewService.review(request, execCtx);
      return {
        ok: true,
        summary: `审查完成：${result.report.issues.length} 个问题`,
        data: {
          reportId: result.report.reportId,
          scope: result.report.scope,
          granularity: result.report.granularity,
          reviewedAt: result.report.reviewedAt,
          issues: result.report.issues,
          dimensionCoverage: result.report.dimensionCoverage,
          adversaryRecord: result.adversaryRecord ?? null,
        },
      };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};