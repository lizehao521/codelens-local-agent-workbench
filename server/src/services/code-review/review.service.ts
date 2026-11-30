/**
 * code-review 组件审查编排服务。
 *
 * 编排文件扫描器 + 六维度检查器 + 对抗校验，聚合六维度结果，持久化审查报告。
 * - 非对抗模式：纯静态分析（确定性），六维度检查器分派 + 严重级别阈值过滤。
 * - 对抗模式：委托 AdversaryService.adversarialReview()，聚合其报告与对抗记录。
 * 被审查文件内容不变（只读，DFX §5.1.1.6）。维度开关关闭标注'已禁用'。
 */
import { randomUUID } from 'node:crypto';
import { scanFiles, type ScannedFile } from './file-scanner.js';
import type { ReviewConfig, ReviewDimension } from './config.js';
import type {
  QualityIssue,
  ReviewReport,
  ReviewRequest,
  ReviewResult,
  ReviewExecutionContext,
} from './types.js';
import type { ReportRepository } from './report.repository.js';
import { checkSyntax } from './dimension-checkers/syntax.checker.js';
import { checkTypeSafety } from './dimension-checkers/type-safety.checker.js';
import { checkStyle } from './dimension-checkers/style.checker.js';
import { checkSecurityPattern } from './dimension-checkers/security-pattern.checker.js';
import { checkDeadCode } from './dimension-checkers/dead-code.checker.js';
import { checkComplexity } from './dimension-checkers/complexity.checker.js';
import { computeCoverage } from './adversary.service.js';
import type { AdversaryService } from './adversary.service.js';
import { AppError } from '../../utils/errors.js';

const DIMENSIONS: readonly ReviewDimension[] = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'];

const SEVERITY_ORDER: Record<string, number> = { '阻塞': 3, '重要': 2, '建议': 1 };

type Checker = (f: ScannedFile, c: ReviewConfig) => Promise<QualityIssue[]>;

const CHECKERS: Record<ReviewDimension, Checker> = {
  语法正确性: checkSyntax,
  类型安全: checkTypeSafety,
  代码风格: checkStyle,
  安全模式: checkSecurityPattern,
  死代码: checkDeadCode,
  圈复杂度: checkComplexity,
};

export class ReviewService {
  constructor(
    private readonly repo: ReportRepository,
    private readonly config: ReviewConfig,
    private readonly adversary?: AdversaryService,
  ) {}

  async review(request: ReviewRequest, ctx: ReviewExecutionContext): Promise<ReviewResult> {
    ctx.reportProgress('review', '开始审查');
    if (!request.scope || request.granularity === undefined) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: scope/granularity 必填', 400);
    }
    if (request.adversarial?.enabled === true) {
      return this.adversarialReview(request, ctx);
    }
    // 非对抗：纯静态分析（确定性）
    const files = await scanFiles(request.scope, request.granularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const allIssues: QualityIssue[] = [];
    for (const file of files) {
      if (file.skipReason) continue;
      for (const dim of DIMENSIONS) {
        if (!request.dimensions[dim]) continue;
        try {
          allIssues.push(...await CHECKERS[dim]!(file, this.config));
        } catch {
          // PARSE_FAILED：该文件维度失败，继续其余维度
        }
      }
    }
    const filtered = this.filterIssues(allIssues, request.severityThreshold);
    const report: ReviewReport = {
      reportId: randomUUID(),
      scope: request.scope,
      granularity: request.granularity,
      reviewedAt: new Date().toISOString(),
      issues: filtered,
      dimensionCoverage: computeCoverage(filtered, request.dimensions),
    };
    await this.repo.saveReport(report);
    ctx.reportProgress('review', '审查完成');
    return { report };
  }

  private async adversarialReview(request: ReviewRequest, ctx: ReviewExecutionContext): Promise<ReviewResult> {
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
    const advResult = await this.adversary.adversarialReview(advReq, ctx);
    const filtered = this.filterIssues(advResult.report.issues, request.severityThreshold);
    const report: ReviewReport = {
      ...advResult.report,
      issues: filtered,
      dimensionCoverage: computeCoverage(filtered, request.dimensions),
    };
    const reportId = await this.repo.saveReport(report);
    await this.repo.saveAdversaryRecord(advResult.record, reportId);
    return { report, adversaryRecord: advResult.record };
  }

  /** 严重级别阈值过滤：低于 threshold 的问题不纳入报告。 */
  private filterIssues(issues: QualityIssue[], threshold: string): QualityIssue[] {
    const min = SEVERITY_ORDER[threshold] ?? 1;
    return issues.filter((i) => (SEVERITY_ORDER[i.severity] ?? 0) >= min);
  }
}