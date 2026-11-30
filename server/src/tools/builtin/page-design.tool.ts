/**
 * page.design 工具定义 — 页面设计的 Agent 契约边界。
 *
 * handler 校验入参（scope/granularity/pageType/designLanguage/adversarial）
 * → 路径校验 → 委托 PageDesignService.design() → 返回 ToolOutcome。
 * 服务持有者 setPageDesignService 由 runtime 装配时注入；handler 委托调用。
 * 异常映射同 design.md §2.2.2.2（STRUCTURE_UNINFERRABLE/ROUTE_CONFLICT/INTERFACE_CONFLICT/PROJECT_MODIFIED_CONFLICT/LLM_UNAVAILABLE）。
 */
import { resolveInSandboxAsync } from './path-jail.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import type { ToolErrorKind } from '../../types/error-kind.js';
import type { PageDesignService } from '../../services/fullstack-adapt/page-design.service.js';
import type { PageDesignRequest, PageDesignResult, PageDesignExecutionContext } from '../../services/fullstack-adapt/types.js';
import { isAppError } from '../../utils/errors.js';

const GRANULARITIES = ['单页面', '多页面', '全站'] as const;
const PAGE_TYPES = ['前端页面', '后端页面'] as const;

interface ErrorSpec { code: string; kind: ToolErrorKind; retryable: boolean; }

const ERROR_MAP: Record<string, ErrorSpec> = {
  TOOL_INVALID_ARGS: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', retryable: false },
  TOOL_SECURITY_DENIED: { code: 'TOOL_SECURITY_DENIED', kind: 'security', retryable: false },
  LLM_UNAVAILABLE: { code: 'LLM_UNAVAILABLE', kind: 'upstream', retryable: true },
  TOOL_TIMEOUT: { code: 'TOOL_TIMEOUT', kind: 'timeout', retryable: true },
  STRUCTURE_UNINFERRABLE: { code: 'STRUCTURE_UNINFERRABLE', kind: 'invalid_args', retryable: false },
  ROUTE_CONFLICT: { code: 'ROUTE_CONFLICT', kind: 'invalid_args', retryable: false },
  INTERFACE_CONFLICT: { code: 'INTERFACE_CONFLICT', kind: 'invalid_args', retryable: false },
  PROJECT_MODIFIED_CONFLICT: { code: 'PROJECT_MODIFIED_CONFLICT', kind: 'invalid_args', retryable: false },
  NOT_FOUND: { code: 'NOT_FOUND', kind: 'not_found', retryable: false },
};

function serviceErrorOutcome(err: unknown): ToolOutcome {
  const message = err instanceof Error ? err.message : String(err);
  const prefix = message.split(':')[0]?.trim() ?? '';
  const spec = ERROR_MAP[prefix];
  if (spec) return { ok: false, summary: spec.code, error: { code: spec.code, kind: spec.kind, message, retryable: spec.retryable } };
  if (isAppError(err)) return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false } };
  return { ok: false, summary: 'TOOL_INTERNAL', error: { code: 'TOOL_INTERNAL', kind: 'internal', message: message.slice(0, 200), retryable: false } };
}

function buildAdversarial(raw: unknown): PageDesignRequest['adversarial'] {
  if (!raw || typeof raw !== 'object') return null;
  const adv = raw as { enabled?: unknown; rounds?: unknown; disputeThreshold?: unknown };
  if (adv.enabled !== true) return null;
  const rounds = Number(adv.rounds ?? 3);
  const disputeThreshold = Number(adv.disputeThreshold ?? 20);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) return null;
  if (!Number.isInteger(disputeThreshold) || disputeThreshold < 1 || disputeThreshold > 100) return null;
  return { enabled: true, rounds, disputeThreshold };
}

let pageDesignService: PageDesignService | undefined;

export function setPageDesignService(svc: PageDesignService): void {
  pageDesignService = svc;
}

export const pageDesignTool: ToolDefinition = {
  name: 'page.design',
  wireName: 'page_design',
  displayName: '页面设计',
  category: 'compute',
  description: '前后端页面设计（路由推断 + 三层组件结构 + 接口映射 + 一致性校验），可选对抗模式多智能体校验。只读，不修改源码。',
  inputSchema: {
    type: 'object',
    properties: {
      scope: { type: 'string', description: '设计范围：文件路径/目录路径/"全站"。沙箱相对路径或授权目录内绝对路径。', maxLength: 1024 },
      granularity: { type: 'string', enum: ['单页面', '多页面', '全站'], description: '设计粒度。' },
      pageType: { type: 'string', enum: ['前端页面', '后端页面'], description: '页面类型。' },
      designLanguage: { type: 'string', description: '设计语言，默认 zh-CN。', maxLength: 16 },
      adversarial: { type: 'object', description: '对抗模式配置。缺省 = 非对抗。', properties: { enabled: { type: 'boolean' }, rounds: { type: 'number', minimum: 1, maximum: 10 }, disputeThreshold: { type: 'number', minimum: 1, maximum: 100 } }, additionalProperties: false },
    },
    required: ['scope', 'granularity', 'pageType'],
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
    if (!pageDesignService) {
      return { ok: false, summary: 'LLM_UNAVAILABLE', error: { code: 'LLM_UNAVAILABLE', kind: 'upstream', message: '页面设计服务未装配', retryable: false } };
    }
    const scope = String(args.scope ?? '');
    const granularity = String(args.granularity ?? '');
    const pageType = String(args.pageType ?? '');
    if (!scope || !GRANULARITIES.includes(granularity as (typeof GRANULARITIES)[number]) || !PAGE_TYPES.includes(pageType as (typeof PAGE_TYPES)[number])) {
      return { ok: false, summary: 'TOOL_INVALID_ARGS', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'scope/granularity/pageType 必填且须为合法枚举值', retryable: false } };
    }
    const designLanguage = String(args.designLanguage ?? 'zh-CN');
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
    const request: PageDesignRequest = { scope, granularity: granularity as PageDesignRequest['granularity'], pageType: pageType as PageDesignRequest['pageType'], designLanguage, adversarial };
    const execCtx: PageDesignExecutionContext = { sandboxRoot: ctx.sandboxRoot, allowedDirs: ctx.allowedDirs, signal: ctx.signal, reportProgress: ctx.reportProgress };
    try {
      const result: PageDesignResult = await pageDesignService.design(request, execCtx);
      return { ok: true, summary: `页面设计完成：${result.pageDesign.interfaceMappings.length} 个接口映射`, data: { pageDesign: result.pageDesign, adversaryRecord: result.adversaryRecord ?? null } };
    } catch (err) {
      return serviceErrorOutcome(err);
    }
  },
};