/**
 * post-sync-verify 组件领域数据模型类型。
 *
 * 与 design.md §2.3.2 类图一致，对齐 spec §6 数据约束。
 * 保留既有 VerificationConclusion / VerifyRange / VerificationRecord / CompletedItem，
 * 扩展 CompletedItem 字段（category / sectionRef），新增 design §2.3.2 要求的全部领域类型。
 *
 * CheckerContext 在此唯一定义，供 baseline-verifier.ts 等子检查器 import（对齐 design §2.2.2.4）。
 */

/** 验证结论取值（文档结论字段四值：验证通过/待验证/追踪中/异常）。 */
export type VerificationConclusion = '验证通过' | '待验证' | '追踪中' | '异常';

/** 验证范围取值。 */
export type VerifyRange = '全部' | '已完成' | '未完成';

/** 已完成项类别（五值联合类型）。 */
export type CompletedCategory = '审计闭环' | '落地模块' | '验收基线' | '推演工作台' | '决策留痕';

/** 未完成项类别（五值联合类型）。 */
export type UncompletedCategory = '未promote候选' | '降级观察项' | '环境遗留' | '派单顽疾' | '合并缺口';

/** 追踪状态（四值联合类型：待授权/待排期/待确认/已缓解未根治）。 */
export type TrackingStatus = '待授权' | '待排期' | '待确认' | '已缓解未根治';

/** 已完成项（扩展 category / sectionRef）。 */
export interface CompletedItem {
  readonly category: CompletedCategory;
  readonly rawText: string;
  readonly sectionRef: string;
}

/** 未完成项。 */
export interface UncompletedItem {
  readonly category: UncompletedCategory;
  readonly rawText: string;
  readonly sectionRef: string;
}

/** 同步状态核查结论项。 */
export interface SyncStatusItem {
  readonly item: string;
  readonly conclusion: string;
}

/** 同步结果报告。 */
export interface SyncReport {
  readonly reportPath: string;
  readonly generatedAt: string;
  readonly syncStatus: readonly SyncStatusItem[];
  readonly completedItems: readonly CompletedItem[];
  readonly uncompletedItems: readonly UncompletedItem[];
}

/** 验证记录项（已完成项核查结果）。 */
export interface VerificationRecord {
  readonly 编号: string;
  readonly 结论: VerificationConclusion;
  readonly 时间戳: string;
  readonly 范围: VerifyRange;
  readonly 备注: string;
  readonly 实证路径: string;
}

/** 追踪项（未完成项追踪记录）。 */
export interface TrackingItem {
  readonly 追踪编号: string;
  readonly 当前状态: TrackingStatus;
  readonly 落地前置条件: string;
  readonly 阻塞原因: string;
  readonly 红线约束标识: string;
}

/** 检查器执行上下文（对齐 design §2.2.2.4）。 */
export interface CheckerContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
}

/** 验证请求。 */
export interface VerifyRequest {
  readonly reportPath: string;
  readonly range: VerifyRange;
}

/** 验证执行上下文。 */
export interface VerifyExecutionContext {
  readonly sandboxRoot: string;
  readonly allowedDirs?: readonly string[];
  readonly signal: AbortSignal;
  readonly reportProgress: (stage: string, message?: string) => void;
}

/** 验证记录（持久化对象，含验证ID/验证时间/验证范围/已完成验证记录列表/未完成追踪记录列表）。 */
export interface VerifyRecord {
  readonly verifyId: string;
  readonly verifiedAt: string;
  readonly range: VerifyRange;
  readonly completedRecords: readonly VerificationRecord[];
  readonly trackingRecords: readonly TrackingItem[];
}

/** 验证结果（服务返回，含 document 全文）。 */
export interface VerifyResult {
  readonly verifyId: string;
  readonly verifiedAt: string;
  readonly range: VerifyRange;
  readonly completedRecords: readonly VerificationRecord[];
  readonly trackingRecords: readonly TrackingItem[];
  readonly document: string;
}