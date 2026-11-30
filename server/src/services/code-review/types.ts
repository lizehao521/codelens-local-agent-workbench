/**
 * code-review 组件领域数据模型类型。
 *
 * 与 design.md §2.3.2 类图一致。
 * ReviewDimension / Severity 复用 config.ts 的定义（re-export），
 * 保证服务层类型单一来源。
 */

import type { ReviewDimension, Severity } from './config.js';

export type { ReviewDimension, Severity };

/** 单个质量问题。 */
export interface QualityIssue {
  filePath: string;
  line: number;
  dimension: ReviewDimension;
  severity: Severity;
  description: string;
  suggestion?: string;
}

/** 维度覆盖：每维度「通过」/「已禁用」或问题列表。 */
export type ReviewDimensionCoverage = Record<ReviewDimension, '通过' | '已禁用' | QualityIssue[]>;

/** 审查报告。 */
export interface ReviewReport {
  reportId: string;
  scope: string;
  granularity: string;
  reviewedAt: string;
  issues: QualityIssue[];
  dimensionCoverage: ReviewDimensionCoverage;
}

/** 注释结果状态机：待确认→已合并/已回滚/已超时。 */
export type AnnotationStatus = '待确认' | '已合并' | '已回滚' | '已超时';

/** 注释生成结果。 */
export interface AnnotationResult {
  resultId: string;
  originalPath: string;
  annotatedContent: string;
  diff: string;
  annotationCount: number;
  status: AnnotationStatus;
  confirmedBy: string;
  uninferrableLines: number[];
}

/** 对抗争议焦点。 */
export interface Dispute {
  filePath: string;
  line: number;
  challenger: string;
  reason: string;
  associatedItem: string;
}

/** 裁决结论。 */
export interface Verdict {
  disputeId: string;
  outcome: '维持' | '修正' | '撤销';
  correctedContent?: string;
  decidedAt: string;
}

/** 对抗校验记录。 */
export interface AdversaryRecord {
  enabled: boolean;
  roundLimit: number;
  actualRounds: number;
  converged: boolean;
  degraded: boolean;
  disputes: Dispute[];
  verdicts: Verdict[];
}

/** 审查请求。 */
export interface ReviewRequest {
  scope: string;
  granularity: '文件级' | '目录级' | '全栈级';
  dimensions: Record<ReviewDimension, boolean>;
  severityThreshold: Severity;
  adversarial: { enabled: true; rounds: number; disputeThreshold: number } | null;
}

/** 注释请求。 */
export interface AnnotateRequest {
  scope: string;
  granularity: '文件级' | '目录级' | '全栈级';
  language: string;
  adversarial: { enabled: true; rounds: number; disputeThreshold: number } | null;
}
/** 审查执行上下文。 */
export interface ReviewExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 审查结果：报告 + 可选对抗记录。 */
export interface ReviewResult {
  readonly report: ReviewReport;
  readonly adversaryRecord?: AdversaryRecord;
}

/** 注释生成执行上下文。 */
export interface AnnotateExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 注释合并执行上下文。 */
export interface MergeExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 注释合并结果。 */
export interface MergeResult {
  readonly resultId: string;
  readonly originalPath: string;
  readonly annotatedContent: string;
  readonly diff: string;
  readonly annotationCount: number;
  readonly status: AnnotationStatus;
  readonly mergedAt?: string;
  readonly rolledBackAt?: string;
}

/** 对抗请求。 */
export interface AdversaryRequest {
  readonly scope: string;
  readonly granularity: '文件级' | '目录级' | '全栈级';
  readonly rounds: number;
  readonly disputeThreshold: number;
}

/** 对抗审查结果：报告 + 对抗记录。 */
export interface AdversaryResult {
  readonly report: ReviewReport;
  readonly record: AdversaryRecord;
}

/** 对抗执行上下文。 */
export interface AdversaryExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 注释对抗结果：注释结果 + 对抗记录。 */
export interface AdversaryAnnotateResult {
  readonly result: AnnotationResult;
  readonly record: AdversaryRecord;
}