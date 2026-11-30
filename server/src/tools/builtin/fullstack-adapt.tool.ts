/**
 * fullstack.adapt 工具定义 — 全栈工程适配的 Agent 契约边界。
 *
 * handler 校验入参（scope/granularity/dimensions/severityThreshold/adversarial）
 * → 路径校验（resolveInSandboxAsync 只读）→ 委托 AdaptService.adapt() → 返回 ToolOutcome。
 * category=compute、approvalMode=none、idempotent=true、timeoutMs=300000、maxResultChars=8000。
 * 服务持有者 setAdaptService 由 runtime 装配时注入；handler 委托调用。
 * 异常映射：TOOL_INVALID_ARGS / TOOL_SECURITY_DENIED / LLM_UNAVAILABLE / TOOL_TIMEOUT。
 * 不执行代码/不类型诊断（职责边界 spec.md §1.4）。
 */
import { resolveInSandboxAsync } from './path-jail.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { AdaptService } from '../../services/fullstack-adapt/adapt.service.js';
import type { AdaptDimension, AdaptLevel } from '../../services/fullstack-adapt/config.js';
import type { AdaptRequest, AdaptResult, AdaptExecutionContext } from '../../services/fullstack-adapt/types.js';
import { isAppError } from '../../utils/errors.js';

const DIMENSIONS = ['目录结构', '配置一致性', '接口契约', '依赖对齐', '路由映射'] as const;
const GRANULARITIES = ['前端层', '后端层', '全栈'] as const;
const LEVELS = ['必要', '建议', '可选'] as const;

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
    return { ok: false, summary: spec.code, error: { code: spec.code, kind: spec.kind, message, retryable: spec.retryable } };
  }
  if (isAppError(err)) {
    return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false } };
  }
  return { ok: false, summary: 'TOOL_INTERNAL', error: { code: 'TOOL_INTERNAL', kind: 'internal', message: message.slice(0, 200), retryable: false } };
}

/** 构建维度开关：缺省全开，显式值覆盖。 */
function buildDimensions(raw: unknown): Record<AdaptDimension, boolean> {
  const out: Record<AdaptDimension, boolean> = {
    目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true,
  };
  if (raw && typeof raw === 'object') {
    const obj = raw as Partial<Record<AdaptDimension, boolean>>;
    for (const d of DIMENSIONS) {
      if (typeof obj[d] === 'boolean') out[d] = obj[d]!;
    }
  }
  return out;
}

/** 构建对抗配置：enabled 非 true 时返回 null。 */
function buildAdversarial(raw: unknown): AdaptRequest['adversarial'] {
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
let adaptService: AdaptService | undefined;

export function setAdaptService(svc: AdaptService): void {
  adaptService = svc;
}

export const fullstackAdaptTool: ToolDefinition = {
  name: 'fullstack.adapt',
  wireName: 'fullstack_adapt',
  displayName: '全栈工程适配',
  category: 'compute',
  description:
    '全栈工程五维度适配（目录结构/配置一致性/接口契约/依赖对齐/路由映射），可选对抗模式多智能体校验。只读扫描，不修改源码，不执行代码/不类型诊断。',
  inputSchema: {
    type: 'object',
    properties: {
      scope: { type: 'string', description: '适配范围：文件路径/目录路径/"全栈"。沙箱相对路径或授权目录内绝对路径。', maxLength: 1024 },
      granularity: { type: 'string', enum: ['前端层', '后端层', '全栈'], description: '适配粒度。' },
      dimensions: { type: 'object', description: '五维度开关。缺省全开。', properties: { 目录结构: { type: 'boolean' }, 配置一致性: { type: 'boolean' }, 接口契约: { type: 'boolean' }, 依赖对齐: { type: 'boolean' }, 路由映射: { type: 'boolean' } }, additionalProperties: false },
      severityThreshold: { type: 'string', enum: ['必要', '建议', '可选'], description: '变更级别阈值。低于阈值的变更不报告。缺省"可选"。' },
      adversarial: { type: 'object', description: '对抗模式配置。缺省 = 非对抗（纯静态分析）。', properties: { enabled: { type: 'boolean' }, rounds: { type: 'number', minimum: 1, maximum: 10, description: '对抗轮次上限，默认 3' }, disputeThreshold: { type: 'number', minimum: 1, maximum: 100, description: '争议焦点阈值，默认 20' } }, additionalProperties: false },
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
    if (!adaptService) {
      return { ok: false, summary: 'LLM_UNAVAILABLE', error: { code: 'LLM_UNAVAILABLE', kind: 'upstream', message: '适配服务未装配', retryable: false } };
    }
    const scope = String(args.scope ?? '');
    const granularity = String(args.granularity ?? '');
    if (!scope || !GRANULARITIES.includes(granularity as (typeof GRANULARITIES)[number])) {
      return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'scope/granularity 必填且 granularity 须为 前端层/后端层/全栈', retryable: false } };
    }
    const levelRaw = String(args.severityThreshold ?? '可选');
    const severityThreshold: AdaptLevel = LEVELS.includes(levelRaw as AdaptLevel) ? (levelRaw as AdaptLevel) : '可选';
    const dimensions = buildDimensions(args.dimensions);
    const adversarial = buildAdversarial(args.adversarial);
    if (args.adversarial && typeof args.adversarial === 'object') {
      const adv = args.adversarial as { enabled?: unknown; rounds?: unknown; disputeThreshold?: unknown };
      if (adv.enabled === true && adversarial === null) {
        return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'adversarial rounds 须为 1-10 整数，disputeThreshold 须为 1-100 整数', retryable: false } };
      }
    }
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, scope, false, undefined, ctx.allowedDirs);
    if (!jail.ok) {
      return { ok: false, summary: 'TOOL_SECURITY_DENIED', error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false } };
    }
    const request: AdaptRequest = { scope, granularity: granularity as AdaptRequest['granularity'], dimensions, severityThreshold, adversarial };
    const execCtx: AdaptExecutionContext = { sandboxRoot: ctx.sandboxRoot, allowedDirs: ctx.allowedDirs, signal: ctx.signal, reportProgress: ctx.reportProgress };
    try {
      const result: AdaptResult = await adaptService.adapt(request, execCtx);
      return { ok: true, summary: `适配完成：${Object.values(result.adaptPlan.dimensionCoverage).filter((v) => Array.isArray(v)).length} 个维度有变更`, data: { adaptPlan: result.adaptPlan, adversaryRecord: result.adversaryRecord ?? null } };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};