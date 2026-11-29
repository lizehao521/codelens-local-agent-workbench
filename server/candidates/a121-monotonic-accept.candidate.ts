// A-12 架构扩展候选（对抗模式产出：CodeLens 实例 A/B 各自实现 → 互相红队 → 督导仲裁综合）
// π 策略自更新单调接受护栏（SkillOpt 式）：候选两阶段提交 + 留出验证 + 可回滚 + fail-closed。
//
// 来源链：
//   - 实例 A 设计：baseVersion 乐观锁 / NO_OP / digest 校验（B 实现缺失的部分）
//   - 实例 B 设计：base/candidate 双表留出评分 / critical 回归检测 / 严格总分提升（A 实现缺失的部分）
//   - 对抗 DUEL-A-1/2/4（A 攻 B）：critical 空集 fail-open、critical 缺键静默跳过、baseVersion 不校验
//   - 对抗 DUEL-B-1/2/3/4（B 攻 A）：关键判据缺失静默跳过、digest 不校验、baseVersion 漂移、NO_OP
//   - 督导仲裁：本文件吸收全部真 finding；双方 no_bug_segments 确认正确的防线原样保留。
//
// 行业依据：自进化八层论 L3 技能层 / SkillOpt「只接受严格提升留出集的编辑」/
// 「留出验证集 + 单调接受 + 可回滚快照」三件套 / Misevolution 防护。

/** 留出集上的一次影子评估：同一套用例分别跑 base policy 与 candidate policy 的逐判据分数。 */
export interface HeldoutScores {
  base: Record<string, number>;
  candidate: Record<string, number>;
}

/** 候选 π' —— 不可变快照，由上层 buildCandidate 产出后交给 acceptCandidate 判定。 */
export interface CandidatePolicy {
  id: string;
  baseVersion: number;
  edits: {
    addedLessons: string[];
    removedLessons?: string[];
    thresholdDeltas: Record<string, number>;
  };
  judgeRunId: number;
  evidenceDigest?: string;
  createdAt: number;
}

export interface AcceptDecision {
  decision: 'accept' | 'reject';
  reason: string;
  scoreBefore: number;
  scoreAfter: number;
  criticalRegressions: string[];
}

const EPS = 1e-9;

/**
 * 单调接受判定（核心护栏）。全部 fail-closed。
 *
 * 采纳的条件（缺一不可）：
 *   1. 证据链一致（传了 evidenceDigest，必须与 currentDigest 相符）；
 *   2. baseVersion === basePolicy.version（乐观锁，防 DUEL-B-3 / DUEL-A-4 版本漂移）；
 *   3. 有实际增量（非 NO_OP，防 DUEL-B-4）；
 *   4. criticalCriteria 非空（防 DUEL-A-1 空集 fail-open）；
 *   5. heldout.base/candidate 键集完全一致、非空、分数均为 [0,1] 有限数；
 *   6. 声明为 critical 的判据都在 heldout 里（防 DUEL-A-2 静默跳过），且无回归；
 *   7. 加权总分严格提升（after > before + EPS）。
 * 任一不满足 → reject（fail-closed），调用方据此不落盘并执行 rollbackPlan。
 *
 * 纯函数：不自主造分、不读 DB、不发网络、不改任何现有调用点。
 */
export function acceptCandidate(
  basePolicy: { version: number; thresholds: Record<string, number>; lessons: string[] },
  candidate: CandidatePolicy,
  heldout: HeldoutScores,
  criticalCriteria: Set<string>,
  currentDigest?: string,
): AcceptDecision {
  const reject = (reason: string, regs: string[] = []): AcceptDecision => ({
    decision: 'reject', reason, scoreBefore: 0, scoreAfter: 0, criticalRegressions: regs,
  });

  // ① 证据链一致性（DUEL-B-2）：digest 可选，传了才校验；传了就必须相等
  if (candidate.evidenceDigest !== undefined && candidate.evidenceDigest !== currentDigest) {
    return reject('EVIDENCE_DIGEST_MISMATCH');
  }

  // ② baseVersion 乐观锁（DUEL-B-3 / DUEL-A-4）
  if (candidate.baseVersion !== basePolicy.version) {
    return reject('BASE_VERSION_DRIFT');
  }

  // ③ 无增量 → 拒绝（DUEL-B-4）
  const noEdits =
    candidate.edits.addedLessons.length === 0 &&
    (candidate.edits.removedLessons?.length ?? 0) === 0 &&
    Object.keys(candidate.edits.thresholdDeltas).length === 0;
  if (noEdits) return reject('NO_OP');

  // ④ critical 护栏必须有定义（DUEL-A-1：空集不得放行）
  if (criticalCriteria.size === 0) return reject('CRITICAL_CRITERIA_EMPTY');

  // ⑤ heldout 完整性：键集一致 + 分数合法（双方 no_bug 确认的防线）
  const baseKeys = Object.keys(heldout?.base ?? {});
  const candKeys = Object.keys(heldout?.candidate ?? {});
  if (baseKeys.length === 0 || candKeys.length === 0) return reject('HELDOUT_EMPTY');
  if (baseKeys.length !== candKeys.length) return reject('HELDOUT_KEY_SET_MISMATCH');
  const allKeys = new Set([...baseKeys, ...candKeys]);
  for (const k of allKeys) {
    const b = heldout.base[k];
    const c = heldout.candidate[k];
    if (b === undefined || c === undefined) return reject(`HELDOUT_MISSING_KEY:${k}`);
    if (typeof b !== 'number' || typeof c !== 'number' || !Number.isFinite(b) || !Number.isFinite(c)) {
      return reject(`HELDOUT_INVALID_SCORE:${k}`);
    }
    if (b < 0 || b > 1 || c < 0 || c > 1) return reject(`HELDOUT_SCORE_OUT_OF_RANGE:${k}`);
  }

  // ⑥ 关键判据：必须在 heldout 里（DUEL-A-2），且不得回归
  const criticalRegressions: string[] = [];
  for (const crit of criticalCriteria) {
    const b = heldout.base[crit];
    const c = heldout.candidate[crit];
    if (b === undefined || c === undefined) {
      return reject(`CRITICAL_CRITERIA_NOT_IN_HELDOUT:${crit}`);
    }
    if (c + EPS < b) criticalRegressions.push(crit);
  }
  if (criticalRegressions.length > 0) {
    return reject(`CRITICAL_REGRESSION:${criticalRegressions.join(',')}`, criticalRegressions);
  }

  // ⑦ 加权总分严格提升（权重由调用方在 heldout 中预加权注入，本函数不二次加权；对 DUEL-B-5/6 的回应）
  const scoreBefore = baseKeys.reduce((a, k) => a + heldout.base[k]!, 0) / baseKeys.length;
  const scoreAfter = candKeys.reduce((a, k) => a + heldout.candidate[k]!, 0) / candKeys.length;
  if (scoreAfter <= scoreBefore + EPS) {
    return { decision: 'reject', reason: 'NO_STRICT_IMPROVEMENT', scoreBefore, scoreAfter, criticalRegressions: [] };
  }

  return { decision: 'accept', reason: 'MONOTONIC_IMPROVEMENT', scoreBefore, scoreAfter, criticalRegressions: [] };
}

/** 候选构造（纯）：产不可变快照。digest 由上层按稳定算法算好后传入。 */
export function buildCandidate(
  baseVersion: number,
  edits: CandidatePolicy['edits'],
  judgeRunId: number,
  evidenceDigest?: string,
): CandidatePolicy {
  return {
    id: `cand-${judgeRunId}-${baseVersion}-${Date.now()}`,
    baseVersion,
    edits: {
      addedLessons: [...(edits.addedLessons ?? [])],
      ...(edits.removedLessons ? { removedLessons: [...edits.removedLessons] } : {}),
      thresholdDeltas: { ...(edits.thresholdDeltas ?? {}) },
    },
    judgeRunId,
    ...(evidenceDigest ? { evidenceDigest } : {}),
    createdAt: Date.now(),
  };
}

export interface RollbackPlan {
  action: 'restore';
  targetVersion: number;
  candidateId: string;
  reason: string;
}

/** 回滚计划（纯）：只返回计划，执行权在上层（保持无副作用；对 DUEL-B-8 的回应：targetVersion 恒为 baseVersion）。 */
export function rollbackPlan(candidate: CandidatePolicy, reason: string): RollbackPlan {
  return {
    action: 'restore',
    targetVersion: candidate.baseVersion,
    candidateId: candidate.id,
    reason: `rollback ${candidate.id} to v${candidate.baseVersion}: ${reason}`,
  };
}
