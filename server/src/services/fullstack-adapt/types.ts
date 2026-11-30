/**
 * fullstack-adapt 组件领域数据模型类型。
 *
 * 与 design.md §2.3.2 类图一致。
 * AdaptDimension / AdaptLevel / AdaptChangeType 复用 config.ts 的定义（re-export），
 * 保证服务层类型单一来源。
 *
 * AdversaryRecord / Dispute / Verdict 复用 code-review 类型结构
 * （server/src/services/code-review/types.ts:52-77）保证对抗语义一致，
 * 仅 Dispute 新增可选 pageId 字段（spec.md §6.7.3）。此处在 fullstack-adapt 内
 * 重新定义（不修改 code-review 既有类型，design.md §1.1.1 扩展方向约束）。
 */

import type { AdaptDimension, AdaptLevel, AdaptChangeType } from './config.js';

export type { AdaptDimension, AdaptLevel, AdaptChangeType };

// ── §5.1 适配编排 ──────────────────────────────────────────────

/** 适配变更。 */
export interface AdaptChange {
  filePath: string;
  line: number;
  dimension: AdaptDimension;
  level: AdaptLevel;
  description: string;
  changeType: AdaptChangeType;
}

/** 维度覆盖：每维度「通过」/「已禁用」或变更清单。 */
export type AdaptDimensionCoverage = Record<AdaptDimension, '通过' | '已禁用' | AdaptChange[]>;

/** 适配方案。 */
export interface AdaptPlan {
  planId: string;
  scope: string;
  granularity: '前端层' | '后端层' | '全栈';
  adaptedAt: string;
  dimensionCoverage: AdaptDimensionCoverage;
  adversaryRecordId?: string;
  /** 适配合并生命周期状态（持久化层技术字段，承载 待确认→已合并/已回滚/已超时）。 */
  status?: '待确认' | '已合并' | '已回滚' | '已超时';
}

/** 适配请求。 */
export interface AdaptRequest {
  scope: string;
  granularity: '前端层' | '后端层' | '全栈';
  dimensions: Record<AdaptDimension, boolean>;
  severityThreshold?: AdaptLevel;
  adversarial: { enabled: true; rounds: number; disputeThreshold: number } | null;
}

/** 适配执行上下文。 */
export interface AdaptExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 适配结果：适配方案 + 可选对抗记录。 */
export interface AdaptResult {
  readonly adaptPlan: AdaptPlan;
  readonly adversaryRecord?: AdversaryRecord;
}

// ── §5.2 页面设计 ──────────────────────────────────────────────

/** HTTP 请求方法。 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** 接口一致性状态。 */
export type InterfaceConsistency = '一致' | '缺失' | '冲突';

/** 接口映射。 */
export interface InterfaceMapping {
  pageId: string;
  method: HttpMethod;
  path: string;
  fieldMapping: string;
  consistency: InterfaceConsistency;
}

/** 组件节点。 */
export interface ComponentNode {
  name: string;
  path: string;
}

/** 三层组件结构（布局/业务/原子）。 */
export interface ComponentStructure {
  layout: ComponentNode[];
  business: ComponentNode[];
  atomic: ComponentNode[];
}

/** 页面设计状态。 */
export type PageDesignStatus = '待确认' | '已确认' | '已落地' | '已冲突';

/** 页面设计稿。 */
export interface PageDesign {
  designId: string;
  pageId: string;
  pageType: '前端页面' | '后端页面';
  routePath: string;
  componentStructure: ComponentStructure;
  interfaceMappings: InterfaceMapping[];
  designStatus: PageDesignStatus;
  adversaryRecordId?: string;
}

/** 页面设计请求。 */
export interface PageDesignRequest {
  scope: string;
  granularity: '单页面' | '多页面' | '全站';
  pageType: '前端页面' | '后端页面';
  designLanguage: string;
  adversarial: { enabled: true; rounds: number; disputeThreshold: number } | null;
}

/** 页面设计执行上下文（复用 AdaptExecutionContext 结构）。 */
export type PageDesignExecutionContext = AdaptExecutionContext;

/** 页面设计结果：页面设计稿 + 可选对抗记录。 */
export interface PageDesignResult {
  readonly pageDesign: PageDesign;
  readonly adversaryRecord?: AdversaryRecord;
}

// ── §5.3 适配合并 ──────────────────────────────────────────────

/** diff 条目：path + mark(+/-/~) + content。 */
export interface DiffEntry {
  path: string;
  mark: '+' | '~' | '-';
  content: string;
}

/** 变更视图：新增/修改/删除。 */
export interface DiffView {
  additions: DiffEntry[];
  modifications: DiffEntry[];
  deletions: DiffEntry[];
}

/** 适配合并状态。 */
export type AdaptMergeStatus = '待确认' | '已合并' | '已回滚' | '已超时';

/** 适配合并结果。 */
export interface AdaptMergeResult {
  mergeId: string;
  planId: string;
  projectPath: string;
  changedProject: string;
  diffView: DiffView;
  changeCount: number;
  mergeStatus: AdaptMergeStatus;
  mergedAt?: string;
  rolledBackAt?: string;
}

/** 适配合并请求。 */
export interface MergeAdaptRequest {
  adaptPlanId: string;
  confirm: boolean;
}

/** 适配合并执行上下文（复用 AdaptExecutionContext 结构）。 */
export type MergeExecutionContext = AdaptExecutionContext;

// ── §5.4/§6.6/§6.7/§6.8 多智能体对抗 ──────────────────────────────

/** 对抗争议焦点（复用 code-review 结构，新增可选 pageId）。 */
export interface Dispute {
  filePath: string;
  line: number;
  /** 争议涉及页面时必填（spec.md §6.7.3）。 */
  pageId?: string;
  challenger: '对抗设计员';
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

/** 对抗请求。 */
export interface FullstackAdversaryRequest {
  scope: string;
  granularity: '前端层' | '后端层' | '全栈';
  rounds: number;
  disputeThreshold: number;
}

/** 对抗执行上下文（复用 code-review 结构）。 */
export interface AdversaryExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 对抗校验结果：适配方案 + 对抗记录。 */
export interface FullstackAdversaryResult {
  readonly adaptPlan: AdaptPlan;
  readonly record: AdversaryRecord;
}

/** 页面设计对抗校验结果：页面设计稿 + 对抗记录。 */
export interface FullstackAdversaryDesignResult {
  readonly pageDesign: PageDesign;
  readonly record: AdversaryRecord;
}