/**
 * A-121 单调接受护栏 —— 真实调用点装配层（接线任务，D-52）。
 *
 * 纯函数内核 monotonic-accept.ts 已就位，但此前只是「孤岛模块」（D-50 诚实标注）。
 * 本文件把它接到 r → π' 的真实采纳点：UpdateService.applyFromJudge 之前。
 *
 * 设计（与 A-14 contract-gate / A-15 budget-gate 同构，向后兼容红线）：
 *  - applyMonotonicGate(next, ctx?) 无 ctx 时原样返回 next → 现有调用与测试行为不变。
 *  - 有 ctx 时：把一次 judge run 的 verdicts 折算成留出集分数（base=历史基线，
 *    candidate=本次判决），用 acceptCandidate 判定 π' 是否「严格提升且关键判据不回归」。
 *  - reject 时返回结构化 { ok:false, decision, rollback }，调用方据此**不落盘**并执行
 *    rollbackPlan；绝不静默放行（fail-closed）。
 *  - 纯函数：不碰 DB/网络/文件。历史基线与 critical 集合由装配层（调用方）算好传入。
 *
 * 诚实边界：judge verdicts 是「同一次任务的不同判据读数」，并非严格的独立留出集；
 * 这里把它们当作「判据级影子评分」使用——单调护栏只保证「采纳的 π' 不劣于基线」，
 * 不承诺统计意义上的泛化提升。真正的留出验证需上层提供双跑评分（ctx.heldout 可注入）。
 */
import {
  acceptCandidate, buildCandidate, rollbackPlan,
  type HeldoutScores, type AcceptDecision, type CandidatePolicy, type RollbackPlan,
} from './monotonic-accept.js';
import type { CriterionVerdict } from '../judge/types.js';
import { rollbackByVersion } from './crossgen-reconcile.js';

/** 调用方装配好的单调门上下文（全部纯数据，不持句柄）。 */
export interface MonotonicGateContext {
  /** 当前 π 快照（版本/阈值/经验）。 */
  basePolicy: { version: number; thresholds: Record<string, number>; lessons: string[] };
  /** 本次判决驱动的经验增量（用于构造候选快照）。 */
  edits: { addedLessons: string[]; removedLessons?: string[]; thresholdDeltas: Record<string, number> };
  /** 本次 judge run id（构造候选快照溯源）。 */
  judgeRunId: number;
  /** 判据级影子评分。candidate 缺省时由 verdicts 折算；base 缺省=全 0 基线。 */
  heldout: HeldoutScores;
  /** 关键判据集合（空集 fail-closed，由 acceptCandidate 拒绝）。 */
  criticalCriteria: Set<string>;
  /** 证据链摘要（可选）：构造候选时附带的 digest（构建时刻）。 */
  evidenceDigest?: string;
  /** 现行 π 证据链摘要（可选）：接受时与 candidate.evidenceDigest 比对；两者都传才校验。 */
  currentDigest?: string;
}

export type MonotonicGateResult<T> =
  | { ok: true; value: T; decision: AcceptDecision }
  | { ok: false; reason: string; decision: AcceptDecision; rollback: RollbackPlan };

/**
 * 对「即将采纳的 π'」叠加单调接受门。
 * @param next 原本要采纳的 π'（无 ctx 时原样透传，向后兼容）
 * @param ctx 单调门上下文；未提供则完全走原逻辑
 */
export function applyMonotonicGate<T>(next: T, ctx?: MonotonicGateContext): T | MonotonicGateResult<T> {
  if (!ctx) return next; // 无契约 → 完全走原逻辑（向后兼容）
  // R5：digest 校验必须可达——候选携带「构建时刻」的 evidenceDigest，接受时与
  // 「现行」currentDigest 比对。此前两者都取自 currentDigest，自比较恒真，校验形同虚设。
  const candidate: CandidatePolicy = buildCandidate(
    ctx.basePolicy.version, ctx.edits, ctx.judgeRunId, ctx.evidenceDigest,
  );
  const decision = acceptCandidate(
    ctx.basePolicy, candidate, ctx.heldout, ctx.criticalCriteria, ctx.currentDigest,
  );
  if (decision.decision === 'accept') {
    return { ok: true, value: next, decision };
  }
  return { ok: false, reason: decision.reason, decision, rollback: rollbackPlan(candidate, decision.reason) };
}

/**
 * 供 AgentLoopDeps 注入的回调类型：装配层持有 judgeRepo/基线，构造 ctx 后调用
 * applyMonotonicGate；拒绝时内部记 rollback 并返回 null（不落盘）。
 * 返回 null 与 applyFromJudge 的「本次不产版本」同义，调用方无需感知差异。
 */
export type MonotonicApplyHook<TPolicy = import('../../repositories/policy.repository.js').Policy> = (
  policy: { applyFromJudge: (run: import('../judge/types.js').JudgeRunResult, runId: number) => import('../../repositories/policy.repository.js').Policy | null },
  run: import('../judge/types.js').JudgeRunResult,
  runId: number,
) => TPolicy | null;

/** 是否单调门拒绝（供调用方一行判定，避免 instanceof 依赖）。 */
export function isMonotonicRejected<T>(r: T | MonotonicGateResult<T>): r is MonotonicGateResult<T> & { ok: false } {
  return typeof r === 'object' && r !== null && 'ok' in r && (r as { ok?: boolean }).ok === false;
}

/** 从 verdicts 折算判据级影子评分（pass=1 / fail=0 / unexec 跳过）。 */
export function verdictsToScores(verdicts: CriterionVerdict[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of verdicts) {
    if (v.status === 'unexec' || v.weightExcluded) continue;
    out[v.criterion] = typeof v.score === 'number' && Number.isFinite(v.score)
      ? Math.max(0, Math.min(1, v.score))
      : v.status === 'pass' ? 1 : 0;
  }
  return out;
}

/** 把历史 verdicts 折算成 base 分数；本次折算成 candidate 分数，键集对齐（缺键补 0）。 */
export function buildHeldout(
  baseVerdicts: CriterionVerdict[],
  candidateVerdicts: CriterionVerdict[],
): HeldoutScores {
  const base = verdictsToScores(baseVerdicts);
  const candidate = verdictsToScores(candidateVerdicts);
  const keys = new Set([...Object.keys(base), ...Object.keys(candidate)]);
  for (const k of keys) {
    if (!(k in base)) base[k] = 0;
    if (!(k in candidate)) candidate[k] = 0;
  }
  return { base, candidate };
}

/** B1：历史判决基线折算——按判据取历次 run 的均分（无读数的判据不出现在结果里）。 */
export function historyScores(
  historyVerdicts: import('../judge/types.js').CriterionVerdict[][],
): Record<string, number> {
  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const run of historyVerdicts) {
    const s = verdictsToScores(run);
    for (const [k, v] of Object.entries(s)) {
      sums[k] = (sums[k] ?? 0) + v;
      counts[k] = (counts[k] ?? 0) + 1;
    }
  }
  const out: Record<string, number> = {};
  for (const k of Object.keys(sums)) out[k] = sums[k]! / counts[k]!;
  return out;
}

/** B1：关键判据相对历史基线的回归名单（本次读数 < 历史均分；无基线/无读数不判回归）。 */
export function detectCriticalRegression(
  runScores: Record<string, number>,
  baseScores: Record<string, number>,
  critical: Set<string>,
  eps = 1e-9,
): string[] {
  const regs: string[] = [];
  for (const c of critical) {
    const b = baseScores[c];
    const r = runScores[c];
    if (b === undefined || r === undefined) continue;
    if (r + eps < b) regs.push(c);
  }
  return regs;
}

/**
 * R6/B1 真实调用点工厂：把单调门接到 UpdateService.applyFromJudge 的采纳链上。
 *
 * 两种模式（默认 observe）：
 *  - observe：**不拦截**，只把本次判决可产生的经验增量算出来并回调 onDecision，
 *    然后原样走 applyFromJudge。用于先让门「可达」并积累观测。
 *  - enforce（B1 解除阻塞）：**投毒隔离语义**。用历史判决基线折算均分，本次判决
 *    在任一关键判据上显著低于历史 → 隔离（return null，不产 π' 版本，reason 带
 *    回归名单）；无历史基线或无回归 → 正常采纳。
 *
 * D-56 语义裁决（B1 复核）：内核 acceptCandidate 的「严格提升」语义**不适用**于
 * 「从失败提炼经验」——失败 run 的读数天然低于历史，严格提升会反向拒绝一切学习。
 * 内核保留给未来的 π' 留出影子跑（真 heldout）；本工厂的 enforce 是投毒隔离
 * （防一次异常/对抗 run 注入坏经验），语义不同、分层并存。冷启动无历史 → 放行
 * （不阻断学习），隔离只在有基线可比时触发。
 */
export interface MonotonicHookDeps<TPolicy> {
  /** 只读：当前 π 快照（版本/阈值/经验）。 */
  getCurrentPolicy(): { version: number; thresholds: Record<string, number>; lessons: string[] };
  /** 只读：本次判决可产生的经验增量（不落库）。 */
  lessonsFor(run: import('../judge/types.js').JudgeRunResult): string[];
  /** 有副作用：真正采纳 π'（与无 hook 时同一入口）。 */
  applyFromJudge(
    run: import('../judge/types.js').JudgeRunResult,
    runId: number,
  ): TPolicy | null;
  mode?: 'observe' | 'enforce';
  /** enforce 模式：历史判决基线（通常取最近 N 次 run 的 verdicts）。
   *  C4-F1：必须排除当前 run —— judge 在调用本门前已落库本轮 verdicts，
   *  不排除会把 candidate 混进 base，稀释回归检测。 */
  historyVerdicts?: (excludeRunId: number) => import('../judge/types.js').CriterionVerdict[][];
  /** enforce 模式：关键判据集合（回归即隔离）。 */
  criticalCriteria?: Set<string>;
  /** 观测/审计回调：每次判定（含 observe）都会带上 reason 与增量经验。 */
  onDecision?(info: {
    mode: 'observe' | 'enforce';
    outcome: 'apply' | 'skip' | 'reject' | 'observe-apply';
    reason: string;
    lessons: string[];
  }): void;
}

export function createMonotonicApplyHook<TPolicy>(
  deps: MonotonicHookDeps<TPolicy>,
): MonotonicApplyHook<TPolicy> {
  return (policy, run, runId) => {
    void policy; // 基线与增量由 deps 注入，保持 hook 签名与 AgentLoopDeps 兼容
    const lessons = deps.lessonsFor(run);
    const mode = deps.mode ?? 'observe';
    if (lessons.length === 0) {
      deps.onDecision?.({ mode, outcome: 'skip', reason: 'NO_FAIL_LESSONS', lessons });
      return null;
    }
    if (mode === 'observe') {
      const next = deps.applyFromJudge(run, runId);
      deps.onDecision?.({
        mode, outcome: next ? 'observe-apply' : 'skip',
        reason: next ? 'OBSERVE_PASS_THROUGH' : 'APPLY_RETURNED_NULL', lessons,
      });
      return next;
    }
    // enforce（B1）：投毒隔离。历史基线可比且关键判据回归 → 隔离本次经验。
    const history = (deps.historyVerdicts?.(runId) ?? []).filter((r) => r.length > 0);
    const baseScores = historyScores(history);
    const runScores = verdictsToScores(run.verdicts);
    const critical = deps.criticalCriteria ?? new Set<string>();
    const regressions = detectCriticalRegression(runScores, baseScores, critical);
    if (regressions.length > 0) {
      deps.onDecision?.({
        mode, outcome: 'reject',
        reason: `CRITICAL_REGRESSION_VS_HISTORY:${regressions.join(',')}`, lessons,
      });
      return null;
    }
    const next = deps.applyFromJudge(run, runId);
    deps.onDecision?.({
      mode, outcome: next ? 'apply' : 'skip',
      reason: next ? 'ADOPT_AFTER_NO_REGRESSION' : 'APPLY_RETURNED_NULL', lessons,
    });
    return next;
  };
}

/** B1 默认关键判据：与 CRITERION_LESSON 的可学习判据同集。 */
export const DEFAULT_CRITICAL_CRITERIA: ReadonlySet<string> = new Set([
  'tool.success_rate', 'task.terminal', 'loop.health', 'approval.friction', 'budget.efficiency',
]);

/**
 * R20/B1 便捷装配：把 UpdateService + Judge 历史适配成 MonotonicApplyHook
 * （runtime 组合根一行接入，避免把装配细节摊进 runtime.ts 触发行数尺子）。
 */
export function createMonotonicApplyHookFromUpdate(policy: {
  getPolicy(): { thresholds?: Record<string, number>; lessons?: string[] };
  currentVersion(): number;
  lessonsFor(run: import('../judge/types.js').JudgeRunResult): string[];
  applyFromJudge(run: import('../judge/types.js').JudgeRunResult, runId: number): unknown;
}, opts?: {
  mode?: 'observe' | 'enforce';
  historyVerdicts?: (excludeRunId: number) => import('../judge/types.js').CriterionVerdict[][];
  criticalCriteria?: Set<string>;
  onDecision?: (info: { mode: 'observe' | 'enforce'; outcome: string; reason: string; lessons: string[] }) => void;
}): MonotonicApplyHook {
  return createMonotonicApplyHook({
    getCurrentPolicy: () => {
      const p = policy.getPolicy();
      return { version: policy.currentVersion(), thresholds: p.thresholds ?? {}, lessons: p.lessons ?? [] };
    },
    lessonsFor: (run) => policy.lessonsFor(run),
    applyFromJudge: (run, runId) => policy.applyFromJudge(run, runId) as never,
    mode: opts?.mode ?? 'observe',
    historyVerdicts: opts?.historyVerdicts,
    criticalCriteria: opts?.criticalCriteria,
    onDecision: opts?.onDecision as never,
  });
}

/** B1/C3 组合根装配：UpdateService + Judge 历史库 + RSI 跨代判决 → hook（runtime 一行接入）。 */
export function createMonotonicApplyHookFromJudgeRepo(policy: {
  getPolicy(): { thresholds?: Record<string, number>; lessons?: string[] };
  currentVersion(): number;
  lessonsFor(run: import('../judge/types.js').JudgeRunResult): string[];
  applyFromJudge(run: import('../judge/types.js').JudgeRunResult, runId: number): unknown;
  reconcileCrossGenerationRollback?(verdictOf: (judgeRunId: number) => 'improved' | 'not_improved' | 'undecidable' | 'refused' | null): unknown;
  listVersions?(): Array<{ version: number; parentVersion: number | null }>;
  rollbackTo?(version: number): unknown;
}, judgeRepo: {
  listRuns(options: { limit?: number }): Array<{ id: number }>;
  listVerdicts(runId: number): Array<{ criterion: string; status: import('../judge/types.js').CriterionVerdict['status']; score?: number | null; weightExcluded?: boolean }>;
}, env?: {
  mode?: 'observe' | 'enforce';
  rsi?: { verdictForRun(judgeRunId: number): 'improved' | 'not_improved' | 'undecidable' | 'refused' | null } | null;
  /** P2-3：heldout 细判（异步两阶段）——reject 时按版本回滚 π′。 */
  heldout?: {
    shadowEvaluate(input: { judgeRunId: number; candidateVersion: number; baseVersion: number }): Promise<{ verdict: string }>;
    /** G1（A.4）：窗口率超阈时细判降级为纯观测（reject 也不回滚）。 */
    isDegraded?(): boolean;
    /** F-1：该版本是否已被判 reject（回滚目标不得装回坏祖先）。 */
    findForVersion?(version: number): { verdict: string } | undefined;
  } | null;
}): MonotonicApplyHook {
  const hook = createMonotonicApplyHookFromUpdate(policy, {
    // E15：隔离/回滚必须可观测——默认打服务端日志（调用方可注入 onDecision 覆盖）
    onDecision: (info) => {
      if (info.outcome === 'reject') console.warn('[monotonic-gate] 隔离经验:', info.reason);
    },
    mode: env?.mode ?? (process.env.MONOTONIC_GATE_MODE === 'enforce' ? 'enforce' : 'observe'),
    historyVerdicts: (excludeRunId: number) => judgeRepo.listRuns({ limit: 5 }).filter((r) => r.id !== excludeRunId).map((r) => judgeRepo.listVerdicts(r.id).map((v) => ({
      layer: 'L1' as const,
      criterion: v.criterion,
      status: v.status,
      ...(typeof v.score === 'number' ? { score: v.score } : {}),
      ...(v.weightExcluded ? { weightExcluded: true } : {}),
    }))),
    criticalCriteria: new Set(DEFAULT_CRITICAL_CRITERIA),
  });
  const mode = env?.mode ?? (process.env.MONOTONIC_GATE_MODE === 'enforce' ? 'enforce' : 'observe');
  // C3 两阶段对账：enforce 时先按上一代跨代判决决定 π' 去留（not_improved/refused → 回滚），
  // 再处理本次判决的经验增量。observe 不触发对账（学习照常落库，「零副作用」仅指对账）——C4-B 指出措辞歧义，已澄清。
  return (policyApi, run, runId) => {
    if (mode === 'enforce' && policy.reconcileCrossGenerationRollback && env?.rsi) {
      try {
        policy.reconcileCrossGenerationRollback((id) => env.rsi!.verdictForRun(id));
      } catch {
        // 对账是旁路能力：失败不拖垮判决/更新主链路
      }
    }
    const before = policy.currentVersion();
    const next = hook(policyApi, run, runId);
    // P2-3：π′ 先采纳（T0），heldout 细判异步进行（T2）；reject → 按版本回滚（T3）。
    // undecidable（含执行器未接线的 U1）按 fail-open 保留 π′——见 p1-tasks §A。
    if (mode === 'enforce' && next && env?.heldout && policy.listVersions && policy.rollbackTo) {
      const after = policy.currentVersion();
      if (after > before) {
        const candidateVersion = after;
        void env.heldout.shadowEvaluate({ judgeRunId: runId, candidateVersion, baseVersion: before })
          .then((rec) => {
            if (rec.verdict === 'reject' && !env.heldout!.isDegraded?.()) {
              rollbackByVersion({
                listVersions: () => policy.listVersions!().map((r) => ({ ...r, sourceJudgment: null })),
                currentVersion: () => policy.currentVersion(),
                rollbackTo: (v: number) => policy.rollbackTo!(v),
              }, candidateVersion, {
                // F-1：回滚目标跳过已判 reject 的祖先
                isRejectedVersion: (v) => env.heldout!.findForVersion?.(v)?.verdict === 'reject',
              });
            }
          })
          .catch((err) => {
            // F-9：细判/回滚失败必须可观测，不得静默吞错
            console.error('[heldout] 细判旁路失败:', err instanceof Error ? err.message : err);
          });
      }
    }
    return next;
  };
}
