/**
 * D33：数据保留与空间回收。
 *
 * 原来的问题：删除会话只释放「页」进 freelist，`auto_vacuum=0` 且从不 VACUUM，
 * 磁盘占用不下降；也没有按时间的清理策略。这里提供：
 *  - 可选的按天保留（RETENTION_DAYS>0；默认 0 = 不静默删用户历史）；
 *  - 非外键审计表的孤儿行清理（会话删除后这些表不会级联）；
 *  - WAL checkpoint(TRUNCATE)；
 *  - freelist 超阈值时 VACUUM / incremental_vacuum 回收空间。
 */

import type { Db } from '../../repositories/db.js';

export interface DbMaintenanceOptions {
  /** 保留天数；0 = 不按时间删除。 */
  retentionDays?: number;
  /** 维护间隔（小时）；0 = 不启动定时器。 */
  maintenanceIntervalHours?: number;
  /** freelist 达到多少页才回收（默认 100）。 */
  vacuumMinFreelistPages?: number;
  log?: (message: string) => void;
}

export interface DbMaintenanceResult {
  prunedSessions: number;
  prunedAuditRows: number;
  checkpointed: boolean;
  vacuumed: boolean;
  freelistPages: number;
}

const DAY_MS = 86_400_000;
const ORPHAN_GRACE_MS = 3_600_000;
/** 没有 FK 到 sessions 的表：会话删除后必须显式清理，否则成为永久孤儿。 */
const ORPHAN_TABLES = [
  'agent_runs',
  'agent_reviews',
  'agent_traces',
  'judge_runs',
  'judge_verdicts',
  'policy_injections',
  'policy_rsi_runs',
];

export class DbMaintenanceService {
  private timer?: NodeJS.Timeout;
  private readonly log: (message: string) => void;

  constructor(
    private readonly db: Db,
    private readonly options: DbMaintenanceOptions = {},
  ) {
    this.log = options.log ?? ((message) => console.warn(`[codelens] ${message}`));
  }

  runOnce(now = Date.now()): DbMaintenanceResult {
    let prunedSessions = 0;
    let prunedAuditRows = 0;
    const retentionDays = this.options.retentionDays ?? 0;

    if (retentionDays > 0) {
      const cutoff = now - retentionDays * DAY_MS;
      // sessions 级联删除 messages / tool_calls / approvals 等带 FK 的明细。
      prunedSessions = this.db.run('DELETE FROM sessions WHERE updated_at < ?', [cutoff]).changes;
      prunedAuditRows += this.db.run('DELETE FROM agent_runs WHERE started_at < ?', [cutoff]).changes;
      prunedAuditRows += this.db.run('DELETE FROM agent_traces WHERE started_at < ?', [cutoff]).changes;
      prunedAuditRows += this.db.run('DELETE FROM judge_runs WHERE created_at < ?', [cutoff]).changes;
      prunedAuditRows += this.db.run('DELETE FROM judge_verdicts WHERE created_at < ?', [cutoff]).changes;
    }

    // 会话删除后的孤儿行：留 1h 宽限，避免误删刚被 D7 收口、仍在收尾的 run。
    const orphanCutoff = now - ORPHAN_GRACE_MS;
    for (const table of ORPHAN_TABLES) {
      const timeColumn = table === 'agent_runs' || table === 'agent_traces' ? 'started_at' : 'created_at';
      try {
        prunedAuditRows += this.db.run(
          `DELETE FROM ${table} WHERE session_id NOT IN (SELECT id FROM sessions) AND ${timeColumn} < ?`,
          [orphanCutoff],
        ).changes;
      } catch {
        // 旧库可能缺表/缺列：维护任务到此为止，不影响主流程。
      }
    }

    let checkpointed = false;
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      checkpointed = true;
    } catch {
      // 有活跃事务时 checkpoint 可能失败：下次维护再试。
    }

    let freelistPages = this.readFreelistPages();
    let vacuumed = false;
    const threshold = this.options.vacuumMinFreelistPages ?? 100;
    if (freelistPages > 0 && freelistPages >= threshold) {
      try {
        const mode = this.db.get<{ auto_vacuum: number }>('PRAGMA auto_vacuum')?.auto_vacuum ?? 0;
        // mode=2 表示 INCREMENTAL：增量回收，避免整库重写。
        this.db.exec(mode === 2 ? 'PRAGMA incremental_vacuum' : 'VACUUM');
        vacuumed = true;
        freelistPages = this.readFreelistPages();
      } catch (err) {
        this.log(`空间回收失败（下次再试）：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return { prunedSessions, prunedAuditRows, checkpointed, vacuumed, freelistPages };
  }

  /** 启动后 60s 跑一次（错开启动高峰），之后按间隔执行；失败只记日志。 */
  start(): void {
    if (this.timer) return;
    const hours = this.options.maintenanceIntervalHours ?? 6;
    if (hours <= 0) return;
    const initial = setTimeout(() => this.runSafely(), 60_000);
    initial.unref();
    this.timer = setInterval(() => this.runSafely(), hours * 3_600_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private readFreelistPages(): number {
    try {
      return Number(this.db.get<{ freelist_count: number }>('PRAGMA freelist_count')?.freelist_count ?? 0);
    } catch {
      return 0;
    }
  }

  private runSafely(): void {
    try {
      const result = this.runOnce();
      if (result.prunedSessions || result.prunedAuditRows || result.vacuumed) {
        this.log(
          `数据维护：清理会话 ${result.prunedSessions} / 审计行 ${result.prunedAuditRows}，` +
            `vacuum=${result.vacuumed}，freelist=${result.freelistPages}`,
        );
      }
    } catch (err) {
      this.log(`数据维护失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** runtime 一行接入：内存库跳过；文件库启动定时维护。 */
export function startDbMaintenance(
  db: Db,
  fileBacked: boolean,
  retentionDays: number,
  intervalHours: number,
): void {
  if (!fileBacked) return;
  new DbMaintenanceService(db, { retentionDays, maintenanceIntervalHours: intervalHours }).start();
}
