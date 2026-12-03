// A-13 candidate — 会话谱系与编排架构（督导仲裁终版，吸收 A/B 双开对抗 finding）
// 红线：纯新增模块，不改 src/、不改 tests/、不 promote 到 CI。
// 架构分层（用户强调）：谱系层→治理层(GovernancePort)→编排层→执行端口(StepPort)，依赖单向向下、端口可独立替换。

/* ==================== 谱系层：Thread / Turn / Item ==================== */
export interface Thread {
  id: string;
  parentId?: string;
  createdAt: number;
  updatedAt: number;
  metadata: Record<string, unknown>;
}
export type TurnStatus = 'running' | 'interrupted' | 'done' | 'aborted';
export type OrchestrationMode = 'react' | 'plan_and_execute' | 'dag';
export interface Item {
  id: string;
  turnId: string;
  kind: 'tool_call' | 'tool_result' | 'thought' | 'message' | 'approval' | 'file_change';
  payload: unknown;
  timestamp: number;
}
export interface Turn {
  id: string;
  threadId: string;
  index: number;
  startedAt: number;
  endedAt?: number;
  status: TurnStatus;
  mode: OrchestrationMode;
  contextSnapshot: unknown;
  items: Item[];
}
export interface ThreadManagerState {
  active: Map<string, Thread>;
  turns: Map<string, Turn[]>;
  running: Set<string>; // 治理层：正在运行的 threadId 集合（防双活跃循环）
}

/* ==================== 治理层端口（依赖倒置：策略可注入） ==================== */
export interface GovernancePort {
  /** 强制权限收窄：子权限必须 ⊆ 父权限，违反则拒绝 fork（fail-closed） */
  narrowPermissions(parent: readonly string[], requested: readonly string[]): string[] | null;
  /** 沙箱等级只能更严格：返回允许的最严格 profile，违反返回 null */
  narrowSandbox(parent: string, requested: string): string | null;
}
const SANDBOX_RANK: Record<string, number> = { strict: 3, moderate: 2, permissive: 1 };
export const defaultGovernance: GovernancePort = {
  narrowPermissions(parent, requested) {
    const parentSet = new Set(parent);
    const extra = requested.filter(p => !parentSet.has(p));
    return extra.length === 0 ? [...new Set(requested)] : null; // 越权即拒
  },
  narrowSandbox(parent, requested) {
    return (SANDBOX_RANK[requested] ?? 0) <= (SANDBOX_RANK[parent] ?? 0) ? requested : parent;
  },
};

/* ==================== 执行端口（编排层只产出意图，IO 由执行层注入） ==================== */
export interface StepIntent {
  nextCtx: unknown;
  done: boolean;
  items: Item[];
}
export type StepPort = (ctx: unknown, stepIndex: number) => Promise<StepIntent>;
export interface LoopBudget { maxSteps: number; } // 治理层：编排层内置步数上限

/* ==================== 谱系层操作（start/resume/fork/interrupt/steer） ==================== */
export function startThread(state: ThreadManagerState, thread: Thread): Thread {
  if (state.active.has(thread.id)) throw new Error('Thread exists');
  state.active.set(thread.id, thread);
  state.turns.set(thread.id, []);
  return thread;
}

export function resumeThread(state: ThreadManagerState, threadId: string, mode: OrchestrationMode, ctx: unknown): Turn {
  const thread = state.active.get(threadId);
  if (!thread) throw new Error('Thread not found');
  const turns = state.turns.get(threadId)!;
  const turn: Turn = {
    id: `turn-${threadId}-${turns.length}`,
    threadId, index: turns.length, startedAt: Date.now(), status: 'running', mode,
    contextSnapshot: ctx, items: [],
  };
  turns.push(turn);
  // R17：running 集此前只有 delete 没有 add，防双活跃集合从未被维护（死写入）。
  // resume 即登记，interrupt/steer 时释放——与注释声明的不变量对齐。
  state.running.add(threadId);
  return turn;
}

export interface ForkSpec {
  childThreadId: string;
  inheritPermissions: string[];
  sandboxProfile: string;
  budgetTokens?: number;
}
export function forkThread(state: ThreadManagerState, parentId: string, spec: ForkSpec, gov: GovernancePort = defaultGovernance): Thread {
  const parent = state.active.get(parentId);
  if (!parent) throw new Error('Parent not found');
  const parentPerms = (parent.metadata.permissions as string[]) ?? [];
  const parentSandbox = (parent.metadata.sandbox as string) ?? 'strict';
  // 修正 B-1：强制收窄，越权即拒（fail-closed），不再盲目信任 spec
  const childPerms = gov.narrowPermissions(parentPerms, spec.inheritPermissions);
  const childSandbox = gov.narrowSandbox(parentSandbox, spec.sandboxProfile);
  if (childPerms === null || childSandbox === null) throw new Error('Fork escalates privileges — rejected');
  const child: Thread = {
    id: spec.childThreadId, parentId, createdAt: Date.now(), updatedAt: Date.now(),
    metadata: { ...parent.metadata, forkedFrom: parentId, permissions: childPerms, sandbox: childSandbox },
  };
  if (spec.budgetTokens) child.metadata.budgetTokens = spec.budgetTokens;
  return startThread(state, child);
}

export function interruptThread(state: ThreadManagerState, threadId: string): Turn | null {
  const turns = state.turns.get(threadId);
  if (!turns?.length) return null;
  const current = turns[turns.length - 1] ?? null;
  if (!current) return null;
  if (current.status === 'running') { current.status = 'interrupted'; current.endedAt = Date.now(); }
  state.running.delete(threadId);
  return current;
}

export function steerThread(state: ThreadManagerState, threadId: string, newCtx: unknown): Turn {
  // 修正 B-2：先中断旧 turn（标记 interrupted + 释放 running），再 resume，杜绝双活跃
  interruptThread(state, threadId);
  return resumeThread(state, threadId, 'react', newCtx);
}

/* ==================== 编排层：统一状态机 + 内置终止保障 ==================== */
export async function advanceOrchestration(
  turn: Turn, step: StepPort, budget: LoopBudget = { maxSteps: 1000 },
): Promise<{ turn: Turn; reason: 'done' | 'budget_exhausted' }> {
  let ctx = turn.contextSnapshot;
  for (let i = 0; i < budget.maxSteps; i++) {
    const { nextCtx, done, items } = await step(ctx, i);
    turn.items.push(...items);
    ctx = nextCtx;
    if (done) { turn.endedAt = Date.now(); turn.status = 'done'; turn.contextSnapshot = ctx; return { turn, reason: 'done' }; }
  }
  // 修正 B-4：编排层自身保证终止，不依赖调用方 step 自觉
  turn.endedAt = Date.now(); turn.status = 'aborted'; turn.contextSnapshot = ctx;
  return { turn, reason: 'budget_exhausted' };
}

/** Kahn 拓扑排序 + 重复边去重（修正 B-3）+ 环检测 */
export function topoSortDAG(nodes: string[], edges: [string, string][]): string[] {
  const adj = new Map<string, Set<string>>();
  const indeg = new Map<string, number>();
  nodes.forEach(n => { adj.set(n, new Set()); indeg.set(n, 0); });
  const seen = new Set<string>();
  for (const [u, v] of edges) {
    const ek = `${u}->${v}`;
    if (seen.has(ek)) continue; // 去重，避免入度重复计数
    seen.add(ek);
    adj.get(u)!.add(v);
    indeg.set(v, indeg.get(v)! + 1);
  }
  const q = nodes.filter(n => indeg.get(n)! === 0);
  const order: string[] = [];
  while (q.length) {
    const u = q.shift()!;
    order.push(u);
    for (const v of adj.get(u)!) {
      const nv = indeg.get(v)! - 1;
      indeg.set(v, nv);
      if (nv === 0) q.push(v);
    }
  }
  if (order.length !== nodes.length) throw new Error('Cycle detected');
  return order;
}
