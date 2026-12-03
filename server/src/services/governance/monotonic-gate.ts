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
  /** 证据链摘要（可选，传了就与候选 digest 校验）。 */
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
  const candidate: CandidatePolicy = buildCandidate(
    ctx.basePolicy.version, ctx.edits, ctx.judgeRunId, ctx.currentDigest,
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
export type MonotonicApplyHook = (
  policy: { applyFromJudge: (run: import('../judge/types.js').JudgeRunResult, runId: number) => import('../../repositories/policy.repository.js').Policy | null },
  run: import('../judge/types.js').JudgeRunResult,
  runId: number,
) => import('../../repositories/policy.repository.js').Policy | null;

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
