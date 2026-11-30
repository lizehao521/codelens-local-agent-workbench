/**
 * code-review 组件注释生成服务。
 *
 * LLM 行级逻辑注释生成 + 语义零改变校验 + diff 生成 + 块注释降级判定。
 * - 注释插入在被注释代码行之前，temperature=0 保确定性。
 * - 语义零改变校验：原代码行内容与顺序完全一致，仅新增注释行；不一致则拒绝（DFX §4.2.2）。
 * - 生成只读，不写入文件系统（写入由 MergeService 负责）。
 * - 对抗模式委托 AdversaryService.adversarialAnnotate()。
 * - 注释结果持久化经 ReportRepository.saveAnnotationResult，状态"待确认"，30 分钟有效期。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { ProviderCapabilities, UpstreamMessage } from '../../types/index.js';
import { scanFiles } from './file-scanner.js';
import type { ReviewConfig } from './config.js';
import type { AnnotationResult, AnnotateRequest, AnnotateExecutionContext } from './types.js';
import type { ReportRepository } from './report.repository.js';
import type { AdversaryService } from './adversary.service.js';
import { verifySemanticZeroChange, computeUninferrable, buildAnnotationDiff } from './annotate-helpers.js';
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

const ANNOTATE_SYSTEM = `你是代码逻辑注释专家。为给定源码生成行级逻辑注释。规则：1) 注释插入在被注释代码行之前；2) 不得改变任何代码行的内容与顺序，仅新增注释行；3) 多行代码共享同一逻辑意图时使用块注释 /* */ 覆盖该行范围；4) 无法推断逻辑的行不添加注释；5) 严格输出注释后的完整文件内容，不要输出任何解释。`;

interface LlmCreds {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export class AnnotateService {
  constructor(
    private readonly repo: ReportRepository,
    private readonly config: ReviewConfig,
    private readonly adapter: OpenAICompatibleAdapter,
    private readonly creds: LlmCreds,
    private readonly adversary?: AdversaryService,
  ) {}

  async annotate(request: AnnotateRequest, ctx: AnnotateExecutionContext): Promise<AnnotationResult> {
    ctx.reportProgress('annotate', '开始注释生成');
    if (!request.scope || request.granularity === undefined) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: scope/granularity 必填', 400);
    }
    if (request.adversarial?.enabled === true) {
      return this.adversarialAnnotate(request, ctx);
    }
    // 非对抗：LLM 行级注释生成
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'FILE_MODIFIED_CONFLICT: 无可用源码', 400);
    }
    const file = sources[0]!;
    const original = file.content;
    // FILE_MODIFIED_CONFLICT：生成前重读比对，防止外部修改
    const current = await readFile(file.absolutePath, 'utf8');
    if (current !== original) {
      throw new AppError('VALIDATION_ERROR', 'FILE_MODIFIED_CONFLICT: 注释生成过程中原文件被外部修改', 400);
    }
    ctx.reportProgress('annotate', 'LLM 注释生成');
    const annotated = await this.generateAnnotated(original, file.relativePath, ctx.signal);
    // 语义零改变校验
    if (!verifySemanticZeroChange(original, annotated, file.extension)) {
      throw new AppError('VALIDATION_ERROR', 'SEMANTIC_CHANGE_DETECTED: 注释后原代码行不一致', 400);
    }
    const diff = buildAnnotationDiff(original, annotated);
    const annotationCount = annotated.split('\n').length - original.split('\n').length;
    const uninferrableLines = computeUninferrable(original, annotated, file.extension);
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
    await this.repo.saveAnnotationResult(result);
    ctx.reportProgress('annotate', `注释完成：${annotationCount} 条注释`);
    return result;
  }

  private async adversarialAnnotate(request: AnnotateRequest, ctx: AnnotateExecutionContext): Promise<AnnotationResult> {
    if (!this.adversary) throw new AppError('VALIDATION_ERROR', 'LLM_UNAVAILABLE: 对抗服务未配置', 400);
    if (!request.adversarial) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: adversarial 配置缺失', 400);
    }
    const advReq = {
      scope: request.scope,
      granularity: request.granularity,
      rounds: request.adversarial.rounds,
      disputeThreshold: request.adversarial.disputeThreshold,
    };
    const advResult = await this.adversary.adversarialAnnotate(advReq, ctx);
    await this.repo.saveAnnotationResult(advResult.result);
    return advResult.result;
  }

  /** LLM 行级注释生成：temperature=0，返回注释后完整文件内容。 */
  private async generateAnnotated(original: string, relativePath: string, signal: AbortSignal): Promise<string> {
    const messages: UpstreamMessage[] = [
      { role: 'system', content: ANNOTATE_SYSTEM },
      {
        role: 'user',
        content: `## 文件路径: ${relativePath}\n## 注释语言: ${this.config.commentLanguage}\n\`\`\`\n${original}\n\`\`\`\n\n请输出注释后的完整文件内容。`,
      },
    ];
    try {
      const r = await this.adapter.chat(
        { baseUrl: this.creds.baseUrl, apiKey: this.creds.apiKey, model: this.creds.model, messages, temperature: 0, maxTokens: 4096, stream: false },
        CAPS,
        signal,
      );
      return r.content;
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      throw new AppError('UPSTREAM_ERROR', `LLM_UNAVAILABLE: ${m}`, 502);
    }
  }
}