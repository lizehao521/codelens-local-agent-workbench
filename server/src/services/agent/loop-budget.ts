/**
 * Loop budget and termination (architecture 4.4, 7.5): T-1..T-5.
 * Pure state machine: the loop feeds it observations, it answers "continue or stop".
 *
 * 2026-12-03 预算语义（用户明确「预算最大、上下文压缩继续无限」）：
 * 主循环的停止条件只有 abort；迭代数 / 工具调用数 / 累计 token / 墙钟
 * 仅作为观测值与审批 deadline 使用，不再触发 budget_exhausted / max_iterations。
 * 需要恢复硬停时，先改这里并补判据，不要只改调用方。
 */

export type BudgetKind = 'iterations' | 'tool_calls' | 'tokens' | 'wall_clock';

export interface BudgetHit {
  kind: BudgetKind;
  /** 该道预算的上限。 */
  limit: number;
  /** 触发时已用量。 */
  used: number;
  /** 触发时已完成的轮次（0 = 首轮之前）。 */
  atStep: number;
}

export type Termination =
  | { kind: 'continue' }
  | {
      kind: 'stop';
      finishReason: 'stop' | 'max_iterations' | 'budget_exhausted' | 'aborted' | 'circuit_open';
      detail: string;
      budget?: BudgetHit;
    };

export interface BudgetState {
  iteration: number;       // LLM calls made so far (1-based when running)
  retriesUsed: number;     // task-level auto-retries consumed (budget 5)
  maxRetries: number;
  startedAt: number;
  totalBudgetMs: number;   // 仅用于审批等待 deadline；不触发主循环停止
  tokenBudget: number;     // 观测值 / 自适应扩展保留；当前不作为停止条件
  /** 自适应软上限（保留）；当前不作为主循环停止条件。 */
  tokenBudgetMax?: number;
  /** 每次扩展的步长（保留）；0/缺省 = 不扩展。 */
  tokenBudgetStep?: number;
  /** 任务累计工具调用次数（每轮 executeBatch 后累加，观测用）。 */
  toolCallsUsed: number;
  /** 工具调用总次数上限（观测值）；当前不作为主循环停止条件。 */
  maxToolCalls: number;
  aborted: boolean;
}

export const DEFAULT_MAX_RETRIES = 5;
/** 审批等待 deadline 的默认值（run-services.ts）；不触发主循环停止。 */
export const TASK_BUDGET_MS = 180_000;
/** token 预算的默认系数（观测/自适应扩展用）；不触发主循环停止。 */
export const TOKEN_BUDGET_CONTEXT_FACTOR = 2;
/** 工具调用观测上限默认值；不触发主循环停止。 */
export const DEFAULT_MAX_TOOL_CALLS = 40;
/** contextWindow 未知时的占位值；不参与主循环停止判定。 */
export const UNLIMITED_TOKEN_BUDGET = Number.MAX_SAFE_INTEGER;

export function deriveTokenBudget(contextWindow: number, factor = TOKEN_BUDGET_CONTEXT_FACTOR): number {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return UNLIMITED_TOKEN_BUDGET;
  return Math.max(1, Math.floor(contextWindow * factor));
}

export function createBudget(overrides: Partial<BudgetState> = {}): BudgetState {
  return {
    iteration: 0,
    retriesUsed: 0,
    maxRetries: DEFAULT_MAX_RETRIES,
    startedAt: Date.now(),
    totalBudgetMs: TASK_BUDGET_MS,
    tokenBudget: UNLIMITED_TOKEN_BUDGET,
    tokenBudgetMax: UNLIMITED_TOKEN_BUDGET,
    tokenBudgetStep: 0,
    toolCallsUsed: 0,
    maxToolCalls: DEFAULT_MAX_TOOL_CALLS,
    aborted: false,
    ...overrides,
  };
}

export function canRetry(state: BudgetState): boolean {
  return state.retriesUsed < state.maxRetries;
}

/**
 * token 预算自适应 helper（保留）；当前主循环未调用，不触发停止。
 * 有明确上限 + 有步长 + 未到硬顶时扩展；返回 null 表示不扩展。
 */
export function extendTokenBudget(
  state: BudgetState,
  usedTokens: number,
): { from: number; to: number } | null {
  const max = state.tokenBudgetMax ?? state.tokenBudget;
  const step = state.tokenBudgetStep ?? 0;
  if (state.tokenBudget === UNLIMITED_TOKEN_BUDGET || usedTokens < state.tokenBudget) return null;
  if (step <= 0 || max <= state.tokenBudget) return null;
  const to = Math.min(max, state.tokenBudget + step);
  if (to <= state.tokenBudget) return null;
  const from = state.tokenBudget;
  state.tokenBudget = to;
  return { from, to };
}

export function consumeRetry(state: BudgetState): void {
  state.retriesUsed += 1;
}

/** 主循环终止判定：当前只响应 abort；usedTokens/usedToolCalls 仅保留兼容，不参与判定。 */
export function checkTermination(
  state: BudgetState,
  usedTokens = 0,
  usedToolCalls = state.toolCallsUsed,
): Termination {
  if (state.aborted) return { kind: 'stop', finishReason: 'aborted', detail: '用户中止了任务' };

  return { kind: 'continue' };
}

export function circuitOpenTermination(toolName: string): Termination {
  return { kind: 'stop', finishReason: 'circuit_open', detail: `工具 ${toolName} 已熔断` };
}
