/**
 * C1 声明：Act 维——启动时收尾 stale `running` run，防止进程崩溃后永久残留。
 *
 * 一次性数据清理（2026-12-03）已收尾 14 条 6.8h–5d 的僵尸；本模块把同一口径
 * 变成启动时自动 reaper。宽限默认 6h，远大于常规任务（90min），同时能覆盖
 * 历史上 6.8h 的僵尸形态。调用方只在 runtime 启动时执行一次。
 */

import type { Db } from '../../repositories/db.js';

export const DEFAULT_STALE_RUN_GRACE_MS = 6 * 60 * 60 * 1000;

export interface RunningRunRow {
  run_id: string;
  started_at: number;
  state_json: string | null;
}

/** 纯选择：started_at 非法时 fail-closed（不清理），避免误杀无法判定的 run。 */
export function selectStaleRunIds(
  rows: readonly RunningRunRow[],
  now: number,
  graceMs: number = DEFAULT_STALE_RUN_GRACE_MS,
): string[] {
  return rows
    .filter((r) => {
      const started = Number(r.started_at);
      return Number.isFinite(started) && now - started >= graceMs;
    })
    .map((r) => r.run_id);
}

/** 启动时收尾：只更新仍为 running 的行，返回实际更新条数。 */
export function reapStaleRunningRuns(
  db: Db,
  now: number = Date.now(),
  graceMs: number = DEFAULT_STALE_RUN_GRACE_MS,
): number {
  const rows = db.all<RunningRunRow>(
    "SELECT run_id, started_at, state_json FROM agent_runs WHERE status = 'running'",
  );
  const stale = new Set(selectStaleRunIds(rows, now, graceMs));
  if (stale.size === 0) return 0;

  return db.transaction(() => {
    let updated = 0;
    for (const row of rows) {
      if (!stale.has(row.run_id)) continue;
      let state = row.state_json;
      try {
        const parsed = JSON.parse(row.state_json || '{}');
        parsed.status = 'aborted';
        parsed.endedAt = now;
        parsed.finishReason = 'aborted';
        state = JSON.stringify(parsed);
      } catch {
        // 保留坏 state_json，只收尾状态字段；不伪造结构化状态。
      }
      const result = db.run(
        "UPDATE agent_runs SET status = 'aborted', ended_at = ?, state_json = ? WHERE run_id = ? AND status = 'running'",
        [now, state, row.run_id],
      );
      updated += result.changes;
    }
    return updated;
  });
}