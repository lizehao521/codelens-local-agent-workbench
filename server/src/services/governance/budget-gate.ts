/**
 * Gateway 预算叠加校验 —— 把预算守卫作为「执行前总闸」的额外一层，最小侵入接入 runGateway。
 *
 *  - applyBudgetGate(base, ctx?) 无 ctx 时原样返回 base → 现有行为不变（向后兼容红线）。
 *  - 有 ctx 时 fail-closed：熔断 open → 拒绝；preflight block（超预算/耗尽/非法）→ 拒绝。
 *  - degrade/allow 放行（软信号不拦截，与 A-15 裁决一致）。
 *  - 纯函数：不碰 DB/网络/文件，账本由 BudgetAuthority 在装配层持有。
 */
import { preflight, type Budget, type Usage, type SpendRequest, type CircuitState } from './budget-guard.js';

export interface BudgetGateContext {
  budget: Budget;
  usage: Usage;
  request: SpendRequest;
  now: number;
  circuit?: CircuitState;
}

export type GateBase = { ok: true; code?: string } | { ok: false; code: string; message?: string };
export type BudgetGateResult = GateBase | { ok: false; code: 'BUDGET_DENIED'; message: string; reason?: string };

/** 对既有网关结果叠加预算校验。无 ctx 原样返回；有 ctx 按 fail-closed 检查。 */
export function applyBudgetGate<B extends GateBase>(base: B, ctx?: BudgetGateContext): B | BudgetGateResult {
  if (!ctx) return base;
  const deny = (message: string, reason?: string): BudgetGateResult => ({ ok: false, code: 'BUDGET_DENIED', message, reason });
  if (ctx.circuit === 'open') return deny('预算守卫熔断中', 'circuit_open');
  const d = preflight(ctx.budget, ctx.usage, ctx.request);
  if (d.block) return deny(d.reason, d.kind);
  return base;
}
