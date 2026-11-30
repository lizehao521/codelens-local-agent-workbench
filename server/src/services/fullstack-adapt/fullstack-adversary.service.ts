/**
 * fullstack-adapt 组件多智能体对抗校验服务（核心）。
 *
 * 多智能体对抗循环：主设计员（独立会话 #1）产出适配方案/页面设计 → 对抗设计员（会话 #2）质疑
 * → 主设计员回应 → 对抗设计员复核 → 收敛/耗尽终止 → 裁决（维持/修正/撤销）。
 * 约束：两角色上下文隔离；temperature=0；串行降级标记；争议焦点截断；回应超时→'撤销'。
 * 持久化由调用方完成（AdaptRepository.saveAdversaryRecord）。
 *
 * 复用 code-review AdversaryService.runLoop 编排模式（质疑→回应→复核→收敛/耗尽），
 * 不继承、不修改 code-review 既有调用。system prompt 替换为全栈适配角色，
 * 输出解析函数参数化。对抗对象从代码质量报告→适配方案/页面设计稿。
 *
 * 状态机（design.md §2.1.3.1）：
 *   s1 主设计员生成 → s4 质疑 → c1 争议焦点为空?(收敛) → t1 截断 → s5 回应
 *   → c2 回应超时?(撤销) → s6 复核 → c3 新争议焦点为空?(收敛) → c4 轮次达上限?(耗尽)
 *   → s7 构建裁决 → s8 输出标记 → 结束
 */

import { randomUUID } from 'node:crypto';
import { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { ProviderCapabilities, UpstreamMessage } from '../../types/index.js';
import { scanFiles } from './adapt-file-scanner.js';
import type { AdaptConfig, AdaptDimension } from './config.js';
import type {
  AdaptPlan,
  AdaptChange,
  PageDesign,
  AdversaryRecord,
  Dispute,
  Verdict,
  FullstackAdversaryRequest,
  FullstackAdversaryResult,
  FullstackAdversaryDesignResult,
  AdversaryExecutionContext,
  AdaptDimensionCoverage,
} from './types.js';
import { AppError } from '../../utils/errors.js';

const CAPS: ProviderCapabilities = {
  nativeTools: false,
  toolChoiceValues: [],
  contextWindow: 8192,
  retainReasoningContent: false,
  requireToolStreamFlag: false,
  explicitParallelToolCalls: false,
  supportsSystemRole: true,
};

const DIMENSIONS: readonly AdaptDimension[] = ['目录结构', '配置一致性', '接口契约', '依赖对齐', '路由映射'];

/** 主设计员 system prompt：全栈适配角色，输出适配方案 JSON。 */
const PRIMARY_SYSTEM = `你是全栈工程适配主设计员。对给定全栈工程执行五维度适配（目录结构/配置一致性/接口契约/依赖对齐/路由映射）。严格输出 JSON：{"adaptPlan":{"planId":"","scope":"","granularity":"前端层|后端层|全栈","adaptedAt":"ISO8601","dimensionCoverage":{"目录结构":"通过|变更清单","配置一致性":"通过|变更清单","接口契约":"通过|变更清单","依赖对齐":"通过|变更清单","路由映射":"通过|变更清单"},"changes":[{"filePath":"","line":0,"dimension":"目录结构|配置一致性|接口契约|依赖对齐|路由映射","level":"必要|建议|可选","description":"","changeType":"新增|修改|删除"}]}}。五维度全覆盖，禁止遗漏。`;

/** page.design 主设计员 system prompt：输出页面设计稿 JSON。 */
const PRIMARY_DESIGN_SYSTEM = `你是页面设计主设计员。对给定全栈工程执行前后端页面设计（路由推断 + 三层组件结构 + 接口映射）。严格输出 JSON：{"pageDesign":{"designId":"","pageId":"","pageType":"前端页面|后端页面","routePath":"","componentStructure":{"layout":[{"name":"","path":""}],"business":[{"name":"","path":""}],"atomic":[{"name":"","path":""}]},"interfaceMappings":[{"pageId":"","method":"GET|POST|PUT|PATCH|DELETE","path":"","fieldMapping":"","consistency":"一致|缺失|冲突"}],"designStatus":"待确认"}}。含数据交互的页面全部标注接口映射，禁止遗漏。`;

/** 对抗设计员 system prompt：输出争议焦点清单 JSON。 */
const CHALLENGER_SYSTEM = `你是对抗设计员。审查主设计员产出的适配方案/页面设计稿，提出争议焦点（每个含文件路径、行号、页面标识(可选)、质疑理由、关联适配项）。严格输出 JSON：{"disputes":[{"filePath":"","line":0,"pageId":"","challenger":"对抗设计员","reason":"","associatedItem":""}]}。无异议返回 {"disputes":[]}。争议焦点必须关联到具体文件路径与行号或页面标识。`;

/** 主设计员回应 prompt 后缀。 */
const RESPOND_PROMPT = `请逐一回应每个争议焦点，输出 JSON：{"responses":[{"index":0,"outcome":"维持|修正|撤销","correctedContent":""}]}`;

interface LlmCreds {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

/** s5 主设计员回应项。 */
interface ResponseItem {
  index: number;
  outcome: string;
  correctedContent?: string;
}

/** 解析 LLM 输出中的首个 JSON 对象。 */
function parseJson<T>(content: string): T | null {
  const s = content.indexOf('{');
  const e = content.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(content.slice(s, e + 1)) as T;
  } catch {
    return null;
  }
}

/** 从变更清单计算维度覆盖：关闭→'已禁用'，有→变更清单，否则→'通过'。 */
export function computeCoverage(
  changes: AdaptChange[],
  dimensions: Readonly<Record<AdaptDimension, boolean>>,
): AdaptDimensionCoverage {
  const c: AdaptDimensionCoverage = {
    目录结构: '通过',
    配置一致性: '通过',
    接口契约: '通过',
    依赖对齐: '通过',
    路由映射: '通过',
  };
  for (const dim of DIMENSIONS) {
    if (!dimensions[dim]) {
      c[dim] = '已禁用';
      continue;
    }
    const dc = changes.filter((ch) => ch.dimension === dim);
    c[dim] = dc.length > 0 ? dc : '通过';
  }
  return c;
}

export class FullstackAdversaryService {
  private readonly degraded: boolean;

  constructor(
    private readonly config: AdaptConfig,
    private readonly adapter: OpenAICompatibleAdapter,
    private readonly creds: LlmCreds,
    opts: { readonly concurrentSupported?: boolean } = {},
  ) {
    this.degraded = !(opts.concurrentSupported === true);
  }

  /** 单次 chat() 调用，返回 content。每次调用 = 独立会话实例。 */
  private async callChat(messages: UpstreamMessage[], signal: AbortSignal): Promise<string> {
    const r = await this.adapter.chat(
      { baseUrl: this.creds.baseUrl, apiKey: this.creds.apiKey, model: this.creds.model, messages, temperature: 0, maxTokens: 2048, stream: false },
      CAPS,
      signal,
    );
    return r.content;
  }

  /** 解析对抗设计员产出的争议焦点清单。 */
  private async parseDisputes(messages: UpstreamMessage[], signal: AbortSignal): Promise<Dispute[]> {
    const c = await this.callChat(messages, signal);
    return parseJson<{ disputes?: Dispute[] }>(c)?.disputes ?? [];
  }

  /** 构建裁决清单：按 index 映射主设计员回应到每个争议焦点。 */
  private buildVerdicts(disputes: Dispute[], responses: ResponseItem[], primaryTimeout: boolean): Verdict[] {
    const v: Verdict[] = [];
    for (let i = 0; i < disputes.length; i += 1) {
      const r = responses[i];
      const o: Verdict['outcome'] =
        !primaryTimeout && r?.outcome === '修正' ? '修正'
        : !primaryTimeout && r?.outcome === '维持' ? '维持' : '撤销';
      v.push({ disputeId: randomUUID(), outcome: o, correctedContent: r?.correctedContent ?? (primaryTimeout ? 'PRIMARY_RESPONSE_TIMEOUT' : undefined), decidedAt: new Date().toISOString() });
    }
    return v;
  }

  private reportMarkers(converged: boolean, actualRounds: number, roundLimit: number, ctx: AdversaryExecutionContext): void {
    if (converged) ctx.reportProgress('adversary', '对抗收敛 ADVERSARY_CONVERGED');
    else if (actualRounds >= roundLimit) ctx.reportProgress('adversary', '轮次耗尽 ADVERSARY_ROUND_EXHAUSTED');
    if (this.degraded) ctx.reportProgress('adversary', '串行降级 ADVERSARY_SERIAL_DEGRADED');
  }

  private buildRecord(request: FullstackAdversaryRequest, actualRounds: number, converged: boolean, disputes: Dispute[], verdicts: Verdict[]): AdversaryRecord {
    return { enabled: true, roundLimit: request.rounds, actualRounds, converged, degraded: this.degraded, disputes, verdicts };
  }

  /** 从维度覆盖中展平出变更清单（LLM 返回 dimensionCoverage 含 AdaptChange[] 时兜底）。 */
  private flattenCoverage(cov: AdaptDimensionCoverage | undefined): AdaptChange[] {
    if (!cov) return [];
    const out: AdaptChange[] = [];
    for (const dim of DIMENSIONS) {
      const v = cov[dim];
      if (Array.isArray(v)) out.push(...v);
    }
    return out;
  }

  /**
   * 对抗循环：s4 质疑 → s5 回应 → s6 复核 → 收敛/耗尽。
   * 两角色各自独立 messages 数组，上下文隔离。actualRounds = s4 调用次数。
   * 争议焦点截断：disputes.length > disputeThreshold 时 slice(0, disputeThreshold)。
   */
  private async runLoop(
    primary: UpstreamMessage[],
    challenger: UpstreamMessage[],
    request: FullstackAdversaryRequest,
    ctx: AdversaryExecutionContext,
    respondPrompt: string,
  ): Promise<{ disputes: Dispute[]; verdicts: Verdict[]; actualRounds: number; converged: boolean }> {
    const allDisputes: Dispute[] = [];
    const allVerdicts: Verdict[] = [];
    let actualRounds = 0;
    let converged = false;
    let disputes: Dispute[] = [];
    for (;;) {
      actualRounds += 1;
      disputes = await this.parseDisputes(challenger, ctx.signal);
      if (disputes.length === 0) {
        converged = true;
        break;
      }
      if (disputes.length > request.disputeThreshold) {
        disputes = disputes.slice(0, request.disputeThreshold);
      }
      allDisputes.push(...disputes);
      ctx.reportProgress('adversary', `第 ${actualRounds} 轮：${disputes.length} 个争议焦点`);
      // s5: 主设计员回应
      const dj = JSON.stringify(disputes);
      primary.push({ role: 'assistant', content: JSON.stringify({ disputes }) });
      primary.push({ role: 'user', content: `## 争议焦点\n${dj}\n\n${respondPrompt}` });
      let responses: ResponseItem[] = [];
      let pt = false;
      try {
        const rc = await this.callChat(primary, ctx.signal);
        responses = parseJson<{ responses?: ResponseItem[] }>(rc)?.responses ?? [];
      } catch {
        pt = true;
      }
      allVerdicts.push(...this.buildVerdicts(disputes, responses, pt));
      // s6: 对抗设计员复核
      challenger.push({ role: 'assistant', content: JSON.stringify({ disputes }) });
      challenger.push({
        role: 'user',
        content: `## 争议焦点\n${dj}\n## 主设计员回应\n${JSON.stringify(responses)}\n\n请复核，输出 JSON（无异议返回空 disputes）。`,
      });
      const nd = await this.parseDisputes(challenger, ctx.signal);
      if (nd.length === 0) {
        converged = true;
        break;
      }
      if (actualRounds >= request.rounds) break;
      disputes = nd;
    }
    return { disputes: allDisputes, verdicts: allVerdicts, actualRounds, converged };
  }

  /** 对抗适配流程：主设计员生成适配方案 → 质疑 → 回应 → 复核 → 收敛/耗尽 → 裁决。 */
  async adversarialAdapt(request: FullstackAdversaryRequest, ctx: AdversaryExecutionContext): Promise<FullstackAdversaryResult> {
    ctx.reportProgress('adversary', '开始对抗适配');
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) throw new AppError('VALIDATION_ERROR', 'ADVERSARY_NO_SOURCE: 无可用源码', 400);
    const primary: UpstreamMessage[] = [{ role: 'system', content: PRIMARY_SYSTEM }];
    const challenger: UpstreamMessage[] = [{ role: 'system', content: CHALLENGER_SYSTEM }];
    const st = sources.map((f) => `### 路径: ${f.relativePath}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n');
    primary.push({ role: 'user', content: `## 工程源码文件\n\n${st}\n\n请执行五维度适配，输出 JSON 适配方案。` });
    let planJson: { adaptPlan?: Partial<AdaptPlan> } | null;
    try {
      const rc = await this.callChat(primary, ctx.signal);
      planJson = parseJson<{ adaptPlan?: Partial<AdaptPlan> }>(rc);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      throw new AppError('UPSTREAM_ERROR', `LLM_UNAVAILABLE: ${m}`, 502);
    }
    const ap = planJson?.adaptPlan;
    const rawChanges = (planJson as { changes?: AdaptChange[] } | null)?.changes;
    const changes: AdaptChange[] = rawChanges ?? this.flattenCoverage(ap?.dimensionCoverage);
    const coverage = computeCoverage(changes, this.config.dimensions);
    const plan: AdaptPlan = {
      planId: randomUUID(),
      scope: request.scope,
      granularity: request.granularity,
      adaptedAt: new Date().toISOString(),
      dimensionCoverage: coverage,
      status: '待确认',
    };
    challenger.push({
      role: 'user',
      content: `## 主设计员适配方案\n${JSON.stringify(plan)}\n\n请提出争议焦点，输出 JSON。`,
    });
    const loop = await this.runLoop(
      primary,
      challenger,
      request,
      ctx,
      RESPOND_PROMPT,
    );
    this.reportMarkers(loop.converged, loop.actualRounds, request.rounds, ctx);
    return { adaptPlan: plan, record: this.buildRecord(request, loop.actualRounds, loop.converged, loop.disputes, loop.verdicts) };
  }

  /** 页面设计对抗流程：主设计员生成页面设计 → 质疑 → 回应 → 复核 → 收敛/耗尽 → 裁决。 */
  async adversarialDesign(request: FullstackAdversaryRequest, ctx: AdversaryExecutionContext): Promise<FullstackAdversaryDesignResult> {
    ctx.reportProgress('adversary', '开始对抗页面设计');
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) throw new AppError('VALIDATION_ERROR', 'ADVERSARY_NO_SOURCE: 无可用源码', 400);
    const primary: UpstreamMessage[] = [{ role: 'system', content: PRIMARY_DESIGN_SYSTEM }];
    const challenger: UpstreamMessage[] = [{ role: 'system', content: CHALLENGER_SYSTEM }];
    const st = sources.map((f) => `### 路径: ${f.relativePath}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n');
    primary.push({ role: 'user', content: `## 工程源码文件\n\n${st}\n\n请执行页面设计，输出 JSON 页面设计稿。` });
    let designJson: { pageDesign?: Partial<PageDesign> } | null;
    try {
      const rc = await this.callChat(primary, ctx.signal);
      designJson = parseJson<{ pageDesign?: Partial<PageDesign> }>(rc);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      throw new AppError('UPSTREAM_ERROR', `LLM_UNAVAILABLE: ${m}`, 502);
    }
    const pd = designJson?.pageDesign;
    const design: PageDesign = {
      designId: randomUUID(),
      pageId: pd?.pageId ?? randomUUID(),
      pageType: pd?.pageType ?? '前端页面',
      routePath: pd?.routePath ?? '/',
      componentStructure: pd?.componentStructure ?? { layout: [], business: [], atomic: [] },
      interfaceMappings: pd?.interfaceMappings ?? [],
      designStatus: '待确认',
    };
    challenger.push({
      role: 'user',
      content: `## 主设计员页面设计稿\n${JSON.stringify(design)}\n\n请提出争议焦点，输出 JSON。`,
    });
    const loop = await this.runLoop(
      primary,
      challenger,
      request,
      ctx,
      RESPOND_PROMPT,
    );
    this.reportMarkers(loop.converged, loop.actualRounds, request.rounds, ctx);
    return { pageDesign: design, record: this.buildRecord(request, loop.actualRounds, loop.converged, loop.disputes, loop.verdicts) };
  }
}