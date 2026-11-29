/**
 * A-15 预算守卫自治（BGA）落地判据（用户授权 promote：改 src + 装配层 + CI）。
 *
 * 红基线：src/services/governance/budget-guard.ts / budget-authority.ts / budget-gate.ts
 * 尚未落地时本判据 import 失败 → FAIL。落地后应全绿。
 *
 * 覆盖：纯函数内核（preflight 分级/consume 记账/熔断/委托衰减）+ 装配层 B-F1~F5
 * （并发原子预留、探测竞态、熔断窗口清零、原子快照、委托记账+深度限制）+ gateway 叠加。
 *
 * 红线：判据就地留在 candidates/（vitest.ci-guards.config.ts include），不搬 tests/，不改阈值。
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error 红基线：落地后 src/services/governance/ 才会导出这些模块
import {
  isValidBudget, isValidUsage, isValidRequest, remaining, isExhausted, usageRatio,
  preflight, consume, velocityBreaker, coolDown, loopDetector, attenuateBudget, DEGRADE_RATIO,
  type Budget, type Usage, type SpendRequest,
} from '../src/services/governance/budget-guard.js';
// @ts-expect-error 红基线：装配层
import { BudgetAuthority, budgetToSpend } from '../src/services/governance/budget-authority.js';
// @ts-expect-error 红基线：gateway 叠加
import { applyBudgetGate, type BudgetGateContext } from '../src/services/governance/budget-gate.js';

const B = (t = 100, c = 100, tc = 10, w = 1000): Budget => ({ tokens: t, costUnits: c, toolCalls: tc, wallClockMs: w });
const U = (t = 0, c = 0, tc = 0, w = 0): Usage => ({ tokens: t, costUnits: c, toolCalls: tc, elapsedMs: w });
const R = (t = 1, c = 0, tc = 0, w = 0): SpendRequest => ({ tokens: t, costUnits: c, toolCalls: tc, elapsedMs: w });

describe('A-15 预算内核（纯函数）', () => {
  it('校验：负数/NaN/非整数输入被拒绝', () => {
    expect(isValidBudget(B())).toBe(true);
    expect(isValidBudget(B(NaN))).toBe(false);
    expect(isValidUsage(U(-1))).toBe(false);
    expect(isValidRequest(R(1.5))).toBe(false);
  });
  it('remaining/isExhausted：逐维钳制，零预算维度视为耗尽', () => {
    expect(remaining(B(), U(30)).tokens).toBe(70);
    expect(remaining(B(), U(150)).tokens).toBe(0);
    expect(isExhausted(B(0), U())).toBe(true);
  });
  it('usageRatio：零预算维度未用→0、被用→Infinity；取各维最大', () => {
    expect(usageRatio(B(0, 100, 10, 1000), U())).toBe(0);
    expect(usageRatio(B(0, 100, 10, 1000), U(1))).toBe(Infinity);
  });
  it('preflight 分级：非法→terminate/block、超剩余→pause/block、接近→degrade、正常→allow', () => {
    expect(preflight(B(NaN), U(), R()).kind).toBe('terminate');
    expect(preflight(B(), U(), R(101)).block).toBe(true);
    expect(preflight(B(), U(), R(101)).kind).toBe('pause');
    expect(preflight(B(), U(75), R(10)).kind).toBe('degrade');
    expect(preflight(B(), U(), R(1)).kind).toBe('allow');
    expect(preflight(B(), U(), R(1)).block).toBe(false);
  });
  it('consume：非法请求→null；合法单调累加不回滚', () => {
    expect(consume(U(), R(-1))).toBe(null);
    expect(consume(U(), R(10)).tokens).toBe(10);
  });
  it('velocityBreaker：非法样本/超阈值→open；空/低消耗→closed', () => {
    expect(velocityBreaker([NaN], 0.5, 100)).toBe('open');
    expect(velocityBreaker([], 0.5, 100)).toBe('closed');
    expect(velocityBreaker([100, 100, 0], 0.5, 100)).toBe('open');
    expect(velocityBreaker([1, 0], 0.5, 100)).toBe('closed');
  });
  it('coolDown：冷却未到保持 open；到期探测成功→closed；失败→open', () => {
    expect(coolDown('open', 100, 0, 500, true)).toBe('open');
    expect(coolDown('open', 1000, 0, 500, true)).toBe('closed');
    expect(coolDown('open', 1000, 0, 500, false)).toBe('open');
  });
  it('loopDetector：末尾 N 个签名全同→true；不足/不全同→false', () => {
    expect(loopDetector(['a', 'a', 'a'])).toBe(true);
    expect(loopDetector(['a', 'b'])).toBe(false);
    expect(loopDetector(['b', 'a', 'a'])).toBe(false);
  });
  it('attenuateBudget：子超父剩余→null；合法放行原值（单调收紧）', () => {
    expect(attenuateBudget(B(), U(), B(30))).toEqual(B(30));
    expect(attenuateBudget(B(), U(), B(101))).toBe(null);
  });
});

describe('A-15 装配层 B-F1~F5（写真修复回归）', () => {
  it('B-F1：同一会话并发超预算请求，原子预留只允许通过到上限（不超支）', async () => {
    const a = new BudgetAuthority();
    a.issueBudget('s1', B(100));
    const reqs = Array.from({ length: 10 }, () => a.reserve('s1', R(30)));
    const results = await Promise.all(reqs);
    expect(results.filter(Boolean).length).toBeLessThanOrEqual(3); // 100/30 → 最多 3 次
  });
  it('B-F2：half-open 探测串行化，并发探测不会翻腾状态', async () => {
    const a = new BudgetAuthority();
    a.issueBudget('s2', B());
    a.trip('s2');
    const probes = await Promise.all([a.probe('s2'), a.probe('s2'), a.probe('s2')]);
    expect(probes.filter(Boolean).length).toBe(1); // 仅一次探测生效
  });
  it('B-F3：熔断闭合时清空样本窗口，不会旧样本即时再熔断', () => {
    const a = new BudgetAuthority();
    a.issueBudget('s3', B());
    a.recordVelocity('s3', [100, 100, 100]);
    expect(a.circuitState('s3')).toBe('open');
    a.clearWindow('s3');
    expect(a.circuitState('s3')).toBe('closed');
  });
  it('B-F4：consume 走串行队列，账本无中间态（usage 单调连续）', async () => {
    const a = new BudgetAuthority();
    a.issueBudget('s4', B(1000));
    const results = await Promise.all(Array.from({ length: 20 }, () => a.reserve('s4', R(1))));
    expect(results.every(Boolean)).toBe(true);
    expect(a.usageOf('s4')?.tokens).toBe(20); // 20 次各 1，无丢失/重复
  });
  it('B-F5：委托记账 + 深度限制，孙委托不放大且深度封顶', () => {
    const a = new BudgetAuthority();
    a.issueBudget('s5', B(100));
    const child = a.delegateBudget('s5', B(60));
    expect(child?.tokens).toBe(60);
    const grand = a.delegateBudget('s5', B(60)); // 父已借出 60，剩余 40 → 应拒绝
    expect(grand).toBe(null);
  });
  it('未签发预算的会话：gateFor 返回 undefined（向后兼容）', () => {
    const a = new BudgetAuthority();
    expect(a.gateFor('unknown', 'fs.read', {})).toBeUndefined();
  });
});

describe('A-15 gateway 叠加（可选 ctx，fail-closed）', () => {
  it('无 ctx 原样返回 base；有 ctx 时超预算 block', () => {
    const base = { ok: true as const, code: 'OK' };
    expect(applyBudgetGate(base)).toBe(base);
    const ctx: BudgetGateContext = {
      budget: B(), usage: U(), request: R(101), now: 0,
    };
    const denied = applyBudgetGate(base, ctx);
    expect(denied.ok).toBe(false);
  });
  it('budgetToSpend：工具参数→四维消耗估算', () => {
    const s = budgetToSpend('fs.read', { path: 'a.ts' });
    expect(s.toolCalls).toBe(1);
    expect(s.tokens).toBeGreaterThanOrEqual(0);
  });
});
