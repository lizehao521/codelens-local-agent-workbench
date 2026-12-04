/**
 * C3 跨代两阶段对账 + π 内容相等判定（从 update.service 抽出，守行数尺子）。
 *
 * 语义（D-57）：π' 先采纳，等跨代四态判决回来再定去留——
 * 最近一条 `judge:run:<id>` 来源的版本若仍是当前版，而该 run 的跨代判决为
 * not_improved / refused → 回滚到它的父版本（回滚本身产生可审计的新版本）；
 * improved / undecidable / 无判决 → 保留。
 */

export interface PolicySnapshotLike {
  thresholds?: Record<string, number>;
  lessons: string[];
  lessonStatus?: Record<string, unknown>;
}

/** 内容相等判定：lessons 与 thresholds 逐项一致（lessonStatus 不参与判定）。 */
export function policyContentEqual(a: PolicySnapshotLike, b: PolicySnapshotLike): boolean {
  if (a.lessons.length !== b.lessons.length) return false;
  for (let i = 0; i < a.lessons.length; i++) {
    if (a.lessons[i] !== b.lessons[i]) return false;
  }
  const ak = Object.keys(a.thresholds ?? {});
  const bk = Object.keys(b.thresholds ?? {});
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if ((a.thresholds ?? {})[k] !== (b.thresholds ?? {})[k]) return false;
  }
  return true;
}

export interface ReconcilePort {
  listVersions(): Array<{ version: number; parentVersion: number | null; sourceJudgment: string | null }>;
  currentVersion(): number;
  rollbackTo(version: number): unknown;
}

export type CrossGenVerdict = 'improved' | 'not_improved' | 'undecidable' | 'refused';

export function reconcileCrossGenerationRollback(
  port: ReconcilePort,
  verdictOf: (judgeRunId: number) => CrossGenVerdict | null,
): { rolledBack: boolean; judgeRunId?: number; verdict?: string; version?: number } {
  const judged = port.listVersions().filter((r) => r.sourceJudgment?.startsWith('judge:run:'));
  const last = judged[judged.length - 1];
  // C4-B：兼容裸 `judge:run:<id>`（无尾冒号）来源，别把这类判决版本静默放过。
  const m = last?.sourceJudgment ? /^judge:run:(\d+)(?::|$)/.exec(last.sourceJudgment) : null;
  if (!last || !m) return { rolledBack: false };
  const judgeRunId = Number(m[1]);
  const verdict = verdictOf(judgeRunId) ?? undefined;
  if (!verdict || verdict === 'improved' || verdict === 'undecidable') {
    return { rolledBack: false, judgeRunId, verdict };
  }
  if (port.currentVersion() !== last.version) return { rolledBack: false, judgeRunId, verdict }; // 已被后续版本覆盖
  if (!last.parentVersion) return { rolledBack: false, judgeRunId, verdict }; // 无父版可回（null 或 0）
  port.rollbackTo(last.parentVersion);
  return { rolledBack: true, judgeRunId, verdict, version: last.version };
}

/**
 * P2-2：heldout 细判拒绝后的回滚（与 C3 粗筛回滚同语义家族）。
 * 目标版本仍是当前版才回滚（幂等：已被覆盖/无父版/版本不存在 → 无动作）。
 * 回滚本身只前滚（rollbackTo 追加等容版本），可审计、可再回滚回来。
 */
export function rollbackByVersion(
  port: ReconcilePort,
  candidateVersion: number,
  opts?: {
    /** F-1：该版本是否已被细判 reject（回滚目标不得是已判坏的祖先）。 */
    isRejectedVersion?: (version: number) => boolean;
  },
): { rolledBack: boolean; version?: number; reason?: string } {
  const rows = port.listVersions();
  const target = rows.find((r) => r.version === candidateVersion);
  if (!target) return { rolledBack: false };
  if (port.currentVersion() !== candidateVersion) return { rolledBack: false }; // 已被覆盖
  // F-1：沿父链找最近一个「未被 reject」的祖先作回滚目标；全是坏祖先则不回滚并告警
  let tv: number | null = target.parentVersion;
  const byVersion = new Map(rows.map((r) => [r.version, r]));
  while (tv) {
    if (!opts?.isRejectedVersion?.(tv)) break;
    const parent = byVersion.get(tv)?.parentVersion ?? null;
    tv = parent;
  }
  if (!tv) return { rolledBack: false, reason: 'NO_CLEAN_ANCESTOR' };
  port.rollbackTo(tv);
  return { rolledBack: true, version: candidateVersion };
}
