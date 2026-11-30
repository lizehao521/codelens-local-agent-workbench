/**
 * code-review 组件对抗校验编排服务。
 * 多智能体对抗循环：主审查员（独立会话 #1）产出报告/注释 → 对抗审查员（会话 #2）质疑
 * → 主审查员回应 → 对抗审查员复核 → 收敛/耗尽终止 → 裁决（维持/修正/撤销）。
 * 约束：两角色上下文隔离；temperature=0；串行降级标记；争议焦点截断；回应超时→'撤销'。
 * 持久化由调用方完成；注释语义校验/diff/不可推断行复用 annotate-helpers。
 */
import { randomUUID } from 'node:crypto';
import { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { ProviderCapabilities, UpstreamMessage } from '../../types/index.js';
import { scanFiles } from './file-scanner.js';
import type { ReviewConfig, ReviewDimension } from './config.js';
import type {
  AdversaryRecord,
  AdversaryRequest,
  AdversaryResult,
  AdversaryAnnotateResult,
  AdversaryExecutionContext,
  Dispute,
  Verdict,
  QualityIssue,
  ReviewReport,
  ReviewDimensionCoverage,
  AnnotationResult,
} from './types.js';
import { AppError } from '../../utils/errors.js';
import { verifySemanticZeroChange, computeUninferrable, buildAnnotationDiff } from './annotate-helpers.js';

const CAPS: ProviderCapabilities = {
  nativeTools: false,
  toolChoiceValues: [],
  contextWindow: 8192,
  retainReasoningContent: false,
  requireToolStreamFlag: false,
  explicitParallelToolCalls: false,
  supportsSystemRole: true,
};

const DIMENSIONS: readonly ReviewDimension[] = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'];

const PRIMARY_SYSTEM = `你是代码质量审查主审查员。对给定源码执行六维度审查（语法正确性/类型安全/代码风格/安全模式/死代码/圈复杂度）。严格输出 JSON：{"issues":[{"filePath":"","line":0,"dimension":"","severity":"阻塞|重要|建议","description":"","suggestion":""}]}。无问题返回 {"issues":[]}。`;

const CHALLENGER_SYSTEM = `你是对抗审查员。审查主审查员的报告，提出争议焦点（每个含文件路径、行号、质疑理由、关联条目）。严格输出 JSON：{"disputes":[{"filePath":"","line":0,"challenger":"对抗审查员","reason":"","associatedItem":""}]}。无异议返回 {"disputes":[]}。`;

const ANNOTATE_SYSTEM = `你是代码逻辑注释专家。为给定源码生成行级逻辑注释。规则：1) 注释插入在被注释代码行之前；2) 不得改变任何代码行的内容与顺序，仅新增注释行；3) 多行代码共享同一逻辑意图时使用块注释 /* */ 覆盖该行范围；4) 无法推断逻辑的行不添加注释；5) 严格输出注释后的完整文件内容，不要输出任何解释。`;

interface LlmCreds {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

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

/** 从问题清单计算维度覆盖：关闭→'已禁用'，有→问题列表，否则→'通过'。 */
export function computeCoverage(
  issues: QualityIssue[],
  dimensions: Readonly<Record<ReviewDimension, boolean>>,
): ReviewDimensionCoverage {
  const c: ReviewDimensionCoverage = {
    语法正确性: '通过',
    类型安全: '通过',
    代码风格: '通过',
    安全模式: '通过',
    死代码: '通过',
    圈复杂度: '通过',
  };
  for (const dim of DIMENSIONS) {
    if (!dimensions[dim]) {
      c[dim] = '已禁用';
      continue;
    }
    const di = issues.filter((i) => i.dimension === dim);
    c[dim] = di.length > 0 ? di : '通过';
  }
  return c;
}

export class AdversaryService {
  private readonly degraded: boolean;

  constructor(
    private readonly config: ReviewConfig,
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

  /** 解析对抗审查员产出的争议焦点清单。 */
  private async parseDisputes(messages: UpstreamMessage[], signal: AbortSignal): Promise<Dispute[]> {
    const c = await this.callChat(messages, signal);
    return parseJson<{ disputes?: Dispute[] }>(c)?.disputes ?? [];
  }

  /** 构建裁决清单：按 index 映射主审查员回应到每个争议焦点。 */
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

  private buildRecord(request: AdversaryRequest, actualRounds: number, converged: boolean, disputes: Dispute[], verdicts: Verdict[]): AdversaryRecord {
    return { enabled: true, roundLimit: request.rounds, actualRounds, converged, degraded: this.degraded, disputes, verdicts };
  }

  /**
   * 对抗循环：s4 质疑 → s5 回应 → s6 复核 → 收敛/耗尽。
   * 两角色各自独立 messages 数组，上下文隔离。actualRounds = s4 调用次数。
   */
  private async runLoop(
    primary: UpstreamMessage[],
    challenger: UpstreamMessage[],
    request: AdversaryRequest,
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
      // s5: 主审查员回应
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
      // s6: 对抗审查员复核
      challenger.push({ role: 'assistant', content: JSON.stringify({ disputes }) });
      challenger.push({
        role: 'user',
        content: `## 争议焦点\n${dj}\n## 主审查员回应\n${JSON.stringify(responses)}\n\n请复核，输出 JSON（无异议返回空 disputes）。`,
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

  /** 对抗审查流程：主审查员报告 → 质疑 → 回应 → 复核 → 收敛/耗尽。 */
  async adversarialReview(request: AdversaryRequest, ctx: AdversaryExecutionContext): Promise<AdversaryResult> {
    ctx.reportProgress('adversary', '开始对抗审查');
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) throw new AppError('VALIDATION_ERROR', 'ADVERSARY_NO_SOURCE: 无可用源码', 400);
    const primary: UpstreamMessage[] = [{ role: 'system', content: PRIMARY_SYSTEM }];
    const challenger: UpstreamMessage[] = [{ role: 'system', content: CHALLENGER_SYSTEM }];
    const st = sources.map((f) => `### 路径: ${f.relativePath}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n');
    primary.push({ role: 'user', content: `## 源码文件\n\n${st}\n\n请审查上述文件，输出 JSON 报告。` });
    const rc = await this.callChat(primary, ctx.signal);
    const parsed = parseJson<{ issues?: QualityIssue[] }>(rc);
    const issues = parsed?.issues ?? [];
    const report: ReviewReport = {
      reportId: randomUUID(),
      scope: request.scope,
      granularity: request.granularity,
      reviewedAt: new Date().toISOString(),
      issues,
      dimensionCoverage: computeCoverage(issues, this.config.dimensions),
    };
    challenger.push({
      role: 'user',
      content: `## 主审查员报告\n${JSON.stringify(report)}\n\n请提出争议焦点，输出 JSON。`,
    });
    const loop = await this.runLoop(
      primary,
      challenger,
      request,
      ctx,
      `请逐一回应，输出 JSON：{"responses":[{"index":0,"outcome":"维持|修正|撤销","correctedContent":""}]}`,
    );
    this.reportMarkers(loop.converged, loop.actualRounds, request.rounds, ctx);
    return { report, record: this.buildRecord(request, loop.actualRounds, loop.converged, loop.disputes, loop.verdicts) };
  }

  /** 注释对抗流程：主审查员生成注释 → 质疑 → 回应 → 复核 → 收敛/耗尽。 */
  async adversarialAnnotate(
    request: AdversaryRequest,
    ctx: AdversaryExecutionContext,
  ): Promise<AdversaryAnnotateResult> {
    ctx.reportProgress('adversary', '开始对抗注释');
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) throw new AppError('VALIDATION_ERROR', 'ADVERSARY_NO_SOURCE: 无可用源码', 400);
    const file = sources[0]!;
    const original = file.content;
    const primary: UpstreamMessage[] = [{ role: 'system', content: ANNOTATE_SYSTEM }];
    const challenger: UpstreamMessage[] = [{ role: 'system', content: CHALLENGER_SYSTEM }];
    primary.push({
      role: 'user',
      content: `## 文件路径: ${file.relativePath}\n## 注释语言: ${this.config.commentLanguage}\n\`\`\`\n${original}\n\`\`\`\n\n请输出注释后的完整文件内容。`,
    });
    let annotated = '';
    try {
      annotated = await this.callChat(primary, ctx.signal);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      throw new AppError('UPSTREAM_ERROR', `LLM_UNAVAILABLE: ${m}`, 502);
    }
    if (!verifySemanticZeroChange(original, annotated, file.extension)) {
      throw new AppError('VALIDATION_ERROR', 'SEMANTIC_CHANGE_DETECTED: 注释后原代码行不一致', 400);
    }
    const diff = buildAnnotationDiff(original, annotated);
    const annotationCount = annotated.split('\n').length - original.split('\n').length;
    const uninferrableLines = computeUninferrable(original, annotated, file.extension);
    challenger.push({
      role: 'user',
      content: `## 注释后代码\n${annotated}\n\n请审查注释质量，提出争议焦点，输出 JSON。`,
    });
    const loop = await this.runLoop(
      primary,
      challenger,
      request,
      ctx,
      `请回应是否需要修正注释，输出 JSON：{"responses":[{"index":0,"outcome":"维持|修正|撤销","correctedContent":""}]}`,
    );
    this.reportMarkers(loop.converged, loop.actualRounds, request.rounds, ctx);
    const now = new Date().toISOString();
    const result: AnnotationResult = {
      resultId: randomUUID(),
      originalPath: file.relativePath,
      annotatedContent: annotated,
      diff,
      annotationCount,
      status: '待确认',
      confirmedBy: now,
      uninferrableLines,
    };
    const record = this.buildRecord(request, loop.actualRounds, loop.converged, loop.disputes, loop.verdicts);
    return { result, record };
  }
}