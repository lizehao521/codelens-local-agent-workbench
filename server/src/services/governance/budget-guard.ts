/**
 * A-15 落地 · 预算守卫自治（Budget-Guarded Autonomy）内核
 * 延续 A-14 权限契约治理层：A-14 管"能不能做"，A-15 管"做多少"。
 *
 * 架构分层：类型层 → 端口层 → 预算内核层 → 熔断层 → 委托预算层
 * 纪律：纯函数、fail-closed、pre-flight（调用前拦截）、本级耗尽不级联。
 *
 * 用户授权 promote：已接入 src/services/governance/ + CI 判据通道。
 */

// ── 类型层 ────────────────────────────────────────────────────────────────
export interface Budget {
  /** token 硬上限（非负整数） */
  tokens: number;
  /** 成本上限（非负整数，最小货币单位，如分） */
  costUnits: number;
  /** 工具调用次数上限（非负整数） */
  toolCalls: number;
  /** 挂钟时间上限 ms（非负整数） */
  wallClockMs: number;
}

export interface Usage {
  tokens: number;
  costUnits: number;
  toolCalls: number;
  elapsedMs: number;
}

export interface SpendRequest {
  tokens: number;
  costUnits: number;
  toolCalls: number;
  /** 本次调用预计耗时 ms */
  elapsedMs: number;
}

export type BudgetAction = 'allow' | 'degrade' | 'pause' | 'terminate';

export interface BudgetDecision {
  kind: BudgetAction;
  reason: string;
  /** 是否应在本次调用前拦截（pre-flight） */
  block: boolean;
}

export interface ClockPort { now(): number; }
export interface MeterPort { measure(req: SpendRequest): Usage; }

// ── 常量 ──────────────────────────────────────────────────────────────────
/** 分级反应阈值：达到 80% 进入 degrade，100% 进入 pause/terminate。 */
export const DEGRADE_RATIO = 0.8;

// ── 端口/工具函数 ─────────────────────────────────────────────────────────
function validDim(v: number): boolean {
  return Number.isInteger(v) && v >= 0;
}
export function isValidBudget(b: Budget): boolean {
  return !!b && validDim(b.tokens) && validDim(b.costUnits) && validDim(b.toolCalls) && validDim(b.wallClockMs);
}
export function isValidUsage(u: Usage): boolean {
  return !!u && validDim(u.tokens) && validDim(u.costUnits) && validDim(u.toolCalls) && validDim(u.elapsedMs);
}
export function isValidRequest(r: SpendRequest): boolean {
  return !!r && validDim(r.tokens) && validDim(r.costUnits) && validDim(r.toolCalls) && validDim(r.elapsedMs);
}

/** 剩余预算（各维度 min，本级耗尽即为 0，不向上级联）。 */
export function remaining(b: Budget, u: Usage): Budget {
  const clamp = (cap: number, used: number) => Math.max(0, cap - used);
  return {
    tokens: clamp(b.tokens, u.tokens),
    costUnits: clamp(b.costUnits, u.costUnits),
    toolCalls: clamp(b.toolCalls, u.toolCalls),
    wallClockMs: clamp(b.wallClockMs, u.elapsedMs),
  };
}

/** 任一维度耗尽即视为本级预算用尽。 */
export function isExhausted(b: Budget, u: Usage): boolean {
  const r = remaining(b, u);
  return r.tokens === 0 || r.costUnits === 0 || r.toolCalls === 0 || r.wallClockMs === 0;
}

/** 使用比例（各维度最大值，用于分级反应）。 */
export function usageRatio(b: Budget, u: Usage): number {
  const ratio = (cap: number, used: number) => cap === 0 ? (used > 0 ? Infinity : 0) : used / cap;
  return Math.max(ratio(b.tokens, u.tokens), ratio(b.costUnits, u.costUnits),
    ratio(b.toolCalls, u.toolCalls), ratio(b.wallClockMs, u.elapsedMs));
}

// ── 预算内核层（pre-flight 分级反应）─────────────────────────────────────
/**
 * 调用前决策：判断本次 request 在给定 budget/usage 下是否放行。
 * fail-closed：非法输入一律 terminate + block。
 * 分级：正常→allow；≥80%→degrade（放行但提示降级）；超限→pause；已耗尽→terminate。
 */
export function preflight(b: Budget, u: Usage, req: SpendRequest): BudgetDecision {
  if (!isValidBudget(b) || !isValidUsage(u) || !isValidRequest(req)) {
    return { kind: 'terminate', reason: 'invalid budget/usage/request (fail-closed)', block: true };
  }
  // 本级已耗尽：终止，不级联父预算
  if (isExhausted(b, u)) {
    return { kind: 'terminate', reason: 'budget exhausted at this level (no cascade)', block: true };
  }
  const r = remaining(b, u);
  // 本次请求在任一维度超出剩余：暂停（不可透支）
  const exceeds = req.tokens > r.tokens || req.costUnits > r.costUnits
    || req.toolCalls > r.toolCalls || req.elapsedMs > r.wallClockMs;
  if (exceeds) {
    return { kind: 'pause', reason: 'request exceeds remaining budget', block: true };
  }
  // 预测本次调用后的使用率 → 分级反应
  const projected: Usage = {
    tokens: u.tokens + req.tokens, costUnits: u.costUnits + req.costUnits,
    toolCalls: u.toolCalls + req.toolCalls, elapsedMs: u.elapsedMs + req.elapsedMs,
  };
  if (usageRatio(b, projected) >= DEGRADE_RATIO) {
    return { kind: 'degrade', reason: 'approaching budget ceiling — prefer cheaper model / compress', block: false };
  }
  return { kind: 'allow', reason: 'within budget', block: false };
}

/** 记账：消费一次 request，返回新 usage。超额不记账（由 preflight 拦截）。 */
export function consume(u: Usage, req: SpendRequest): Usage | null {
  if (!isValidUsage(u) || !isValidRequest(req)) return null;
  return {
    tokens: u.tokens + req.tokens, costUnits: u.costUnits + req.costUnits,
    toolCalls: u.toolCalls + req.toolCalls, elapsedMs: u.elapsedMs + req.elapsedMs,
  };
}

// ── 熔断层 ────────────────────────────────────────────────────────────────
export type CircuitState = 'closed' | 'open' | 'half-open';

/** token-velocity 熔断：窗口内高消耗样本占比超阈值则跳闸；非法样本 fail-closed 跳闸。 */
export function velocityBreaker(samples: readonly number[], threshold: number, highVelocity: number): CircuitState {
  if (!Array.isArray(samples) || !Number.isFinite(threshold) || !Number.isFinite(highVelocity)) return 'open';
  if (samples.length === 0) return 'closed';
  // fail-closed：任一样本非法（NaN/Infinity/负）即跳闸，防注入 NaN 伪装低消耗绕过熔断
  if (samples.some(s => !Number.isFinite(s) || s < 0)) return 'open';
  const hot = samples.filter(s => s >= highVelocity).length;
  return hot / samples.length > threshold ? 'open' : 'closed';
}

/** 冷却后半开试探成功则闭合，否则重新打开。 */
export function coolDown(state: CircuitState, now: number, openedAt: number, cooldownMs: number, probeOk: boolean): CircuitState {
  if (state !== 'open') return state;
  if (!Number.isFinite(now) || !Number.isFinite(openedAt) || !Number.isFinite(cooldownMs) || cooldownMs < 0) return 'open';
  if (now - openedAt < cooldownMs) return 'open';
  return probeOk ? 'closed' : 'open';
}

/** loop detector：最近 N 个签名高度重复（≥ threshold）判定无进展循环。 */
export function loopDetector(recentSignatures: readonly string[], threshold = 3): boolean {
  if (!Array.isArray(recentSignatures) || recentSignatures.length < threshold) return false;
  const tail = recentSignatures.slice(-threshold);
  return tail.every(s => s === tail[0]);
}

// ── 委托预算层 ────────────────────────────────────────────────────────────
/**
 * 委托预算衰减：子预算 cap ≤ 父剩余（单调收紧），子不可放宽。
 * 返回 null 表示拒绝（子请求试图超出父能力）。
 */
export function attenuateBudget(parent: Budget, parentUsage: Usage, childRequest: Budget): Budget | null {
  if (!isValidBudget(parent) || !isValidUsage(parentUsage) || !isValidBudget(childRequest)) return null;
  const left = remaining(parent, parentUsage);
  const take = (cap: number, req: number) => req <= cap ? req : null;
  const tokens = take(left.tokens, childRequest.tokens);
  const costUnits = take(left.costUnits, childRequest.costUnits);
  const toolCalls = take(left.toolCalls, childRequest.toolCalls);
  const wallClockMs = take(left.wallClockMs, childRequest.wallClockMs);
  if (tokens === null || costUnits === null || toolCalls === null || wallClockMs === null) return null;
  return { tokens, costUnits, toolCalls, wallClockMs };
}
