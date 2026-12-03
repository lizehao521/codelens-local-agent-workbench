/**
 * 自适应输出预算（A-16 输出续写维修）。
 *
 * 推理型模型（reasoning_content）会把 max_tokens 先花在思考上：
 * 预算小的时候，上游以 finish_reason=length 结束，正文与工具调用都是空的，
 * 看起来像「上游返回空响应」，实际是预算不够。
 *
 * 旧实现两处致命缺陷（长任务书场景 8192 全烧 reasoning）：
 *   - CAP=4096 比调用方原值 8192 还低 → 重试反而「降预算」，越试越糟；
 *   - 只有一次机会（布尔 budgetAdapted）→ reasoning 再次吃满就没有第二次。
 *
 * A-16 规则：
 *   - 下限 2048：推理型模型几乎不可能在更低预算下产出工具调用；
 *   - 翻倍但 CAP 抬到 1,048,576 ≥ 任何合理调用方原值，保证「放大」不是「降档」；
 *   - 最多 OUTPUT_BUDGET_MAX_RETRIES 次放大（8192→16384→32768→65536→131072→262144→524288→1M），
 *     次数用尽后强制降级为「已落盘截断正文」收尾，不无限重试。
 */
export const OUTPUT_BUDGET_MIN = 2048;
export const OUTPUT_BUDGET_CAP = 1_048_576;
export const OUTPUT_BUDGET_MAX_RETRIES = 3;

export function adaptOutputBudget(current: number): number {
  if (!Number.isFinite(current) || current <= 0) return OUTPUT_BUDGET_MIN;
  return Math.min(Math.max(current * 2, OUTPUT_BUDGET_MIN), OUTPUT_BUDGET_CAP);
}
