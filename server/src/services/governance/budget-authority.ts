/**
 * 预算权威服务 —— 装配层门面（A-15 落地，补 B-F1~F5）。
 *
 * 纯函数内核（budget-guard.ts）不持有共享状态；并发/时序/委托记账在此装配层解决：
 *  - B-F1/F4：单会话串行队列（mutex），reserve 内 preflight + 原子扣减，杜绝并发超支/中间态。
 *  - B-F2：probe 串行化并去重，同一冷却窗内仅一次探测生效，防 half-open 状态翻腾。
 *  - B-F3：熔断闭合时清空样本窗口，防旧样本即时再熔断（flapping）。
 *  - B-F5：委托从父可用额度记账扣减 + 深度上限，杜绝指数级放大。
 *
 * 启用语义（向后兼容）：只有显式 issueBudget 的会话才 gateFor 产出 ctx；
 * 未签发会话返回 undefined → gateway 原样放行，现有行为不变。
 */
import {
  remaining, isExhausted, usageRatio, preflight, consume, velocityBreaker, coolDown,
  DEGRADE_RATIO, type Budget, type Usage, type SpendRequest, type CircuitState,
} from './budget-guard.js';
import type { BudgetGateContext } from './budget-gate.js';

const MAX_DEPTH = 5;
interface Ledger {
  budget: Budget;
  usage: Usage;
  circuit: CircuitState;
  samples: number[];
  openedAt: number;
  depth: number;
  chain: Promise<unknown>;
  probing: boolean;
}

/** Promise 串行队列：把 fn 挂到会话链尾，保证同会话操作原子顺序执行。 */
function enqueue<T>(l: Ledger, fn: () => T | Promise<T>): Promise<T> {
  const next = l.chain.then(fn, fn);
  l.chain = next.catch(() => undefined);
  return next;
}

export class BudgetAuthority {
  private readonly ledgers = new Map<string, Ledger>();
  private now: () => number;

  constructor(opts?: { now?: () => number }) { this.now = opts?.now ?? Date.now; }

  /** 为会话签发预算账本（默认全部四维上限）。 */
  issueBudget(sessionId: string, budget: Budget, depth = 0): void {
    this.ledgers.set(sessionId, {
      budget: { ...budget }, usage: { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 },
      circuit: 'closed', samples: [], openedAt: 0, depth, chain: Promise.resolve(), probing: false,
    });
  }

  /** B-F1/F4：原子预留——串行 preflight + 扣减，超预算返回 null。 */
  reserve(sessionId: string, req: SpendRequest): Promise<Usage | null> {
    const l = this.ledgers.get(sessionId);
    if (!l) return Promise.resolve(null);
    return enqueue(l, () => {
      const d = preflight(l.budget, l.usage, req);
      if (d.block) return null;
      const next = consume(l.usage, req);
      if (!next) return null;
      l.usage = next; // 原子提交，无中间态
      return next;
    });
  }

  /** B-F2：探测去重——入队前同步占位，同一时刻仅一个 probe 生效（防状态翻腾）。 */
  probe(sessionId: string): Promise<boolean> {
    const l = this.ledgers.get(sessionId);
    if (!l || l.probing) return Promise.resolve(false);
    l.probing = true; // 同步占位：并发调用在入队前就被挡回
    return enqueue(l, () => {
      const next = coolDown(l.circuit, this.now(), l.openedAt, 1000, true);
      l.circuit = next;
      if (next === 'closed') { l.samples = []; l.openedAt = 0; } // B-F3 闭合清窗
      return next === 'closed';
    }).finally(() => { l.probing = false; });
  }

  /** 记录 token-velocity 样本；超阈值跳闸并记录 openedAt（B-F3）。 */
  recordVelocity(sessionId: string, samples: number[]): void {
    const l = this.ledgers.get(sessionId);
    if (!l) return;
    l.samples = [...samples];
    const state = velocityBreaker(l.samples, 0.5, 100);
    if (state === 'open' && l.circuit !== 'open') { l.circuit = 'open'; l.openedAt = this.now(); }
  }

  /** B-F3：显式清窗（闭合或人工复位时调用）。 */
  clearWindow(sessionId: string): void {
    const l = this.ledgers.get(sessionId);
    if (!l) return;
    l.samples = [];
    l.circuit = 'closed';
    l.openedAt = 0;
  }

  /** 手动跳闸（测试/运维用）。 */
  trip(sessionId: string): void {
    const l = this.ledgers.get(sessionId);
    if (l) { l.circuit = 'open'; l.openedAt = 0; }
  }

  /** B-F5：委托记账 + 深度上限——从父可用额度扣减，子预算不得放大。 */
  delegateBudget(sessionId: string, childCap: Budget): Budget | null {
    const l = this.ledgers.get(sessionId);
    if (!l || l.depth >= MAX_DEPTH) return null;
    const left = remaining(l.budget, l.usage);
    if (childCap.tokens > left.tokens || childCap.costUnits > left.costUnits
      || childCap.toolCalls > left.toolCalls || childCap.wallClockMs > left.wallClockMs) return null;
    // 记账：把借出的额度计入父 usage，防同一父被多次借空
    l.usage = {
      tokens: l.usage.tokens + childCap.tokens, costUnits: l.usage.costUnits + childCap.costUnits,
      toolCalls: l.usage.toolCalls + childCap.toolCalls, elapsedMs: l.usage.elapsedMs + childCap.wallClockMs,
    };
    return { ...childCap };
  }

  circuitState(sessionId: string): CircuitState { return this.ledgers.get(sessionId)?.circuit ?? 'closed'; }
  usageOf(sessionId: string): Usage | undefined { return this.ledgers.get(sessionId)?.usage; }
  hasBudget(sessionId: string): boolean { return this.ledgers.has(sessionId); }

  /** 产出某次工具调用的预算叠加上下文；未签发会话返回 undefined。 */
  gateFor(sessionId: string, toolName: string, args: Record<string, unknown>, now = this.now()): BudgetGateContext | undefined {
    const l = this.ledgers.get(sessionId);
    if (!l) return undefined;
    return { budget: l.budget, usage: l.usage, request: budgetToSpend(toolName, args), now, circuit: l.circuit };
  }
}

/** 工具名/参数 → 四维消耗估算（保守默认：1 次调用 + token 粗估）。 */
export function budgetToSpend(toolName: string, args: Record<string, unknown>): SpendRequest {
  const n = String(toolName || '');
  const payload = JSON.stringify(args ?? {});
  const tokens = Math.min(4096, Math.ceil(payload.length / 4));
  if (n.startsWith('web.') || n === 'http.request' || n.startsWith('mcp__')) {
    return { tokens, costUnits: 1, toolCalls: 1, elapsedMs: 2000 };
  }
  if (n === 'sys.exec' || n === 'rsi.exec' || n === 'test.run' || n === 'eval.run') {
    return { tokens, costUnits: 1, toolCalls: 1, elapsedMs: 5000 };
  }
  return { tokens, costUnits: 0, toolCalls: 1, elapsedMs: 500 };
}
