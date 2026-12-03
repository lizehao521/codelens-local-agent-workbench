/**
 * D33：保留策略与空间回收。验证「删除会话后磁盘占用能下来」以及可选的按天清理。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { DbMaintenanceService } from '../src/services/maintenance/db-maintenance.service.js';

const dirs: string[] = [];
const DAY = 86_400_000;

function freshDb(): Db {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-maint-'));
  dirs.push(dir);
  const db = createDb(path.join(dir, 'maint.db'));
  db.exec(SCHEMA_SQL);
  return db;
}

function freelistPages(db: Db): number {
  return Number(db.get<{ freelist_count: number }>('PRAGMA freelist_count')?.freelist_count ?? 0);
}

function insertSession(db: Db, id: string, at: number, summary = ''): void {
  db.run(
    'INSERT INTO sessions (id, title, provider, model, message_count, total_tokens, summary, created_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)',
    [id, id, 'p', 'm', summary, at, at],
  );
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('D33 数据维护', () => {
  it('按天保留：过期会话级联删除，非外键审计表的孤儿行同步清理', () => {
    const db = freshDb();
    const now = Date.UTC(2026, 11, 3);
    const old = now - 40 * DAY;
    insertSession(db, 'old', old);
    insertSession(db, 'fresh', now);
    db.run('INSERT INTO agent_runs (run_id, session_id, status, started_at) VALUES (?, ?, ?, ?)', ['r-old', 'old', 'ok', old]);
    db.run('INSERT INTO agent_traces (id, session_id, root_name, status, started_at) VALUES (?, ?, ?, ?, ?)', ['t-old', 'old', 'root', 'ok', old]);
    db.run('INSERT INTO judge_runs (session_id, verdict, created_at) VALUES (?, ?, ?)', ['old', 'pass', old]);
    // 会话早被删掉的孤儿 run（超过 1h 宽限）
    db.run('INSERT INTO agent_runs (run_id, session_id, status, started_at) VALUES (?, ?, ?, ?)', ['r-ghost', 'ghost', 'ok', old]);

    const svc = new DbMaintenanceService(db, { retentionDays: 30, vacuumMinFreelistPages: 999_999, log: () => undefined });
    const result = svc.runOnce(now);

    expect(db.get<{ c: number }>('SELECT COUNT(*) c FROM sessions WHERE id = ?', ['old'])?.c).toBe(0);
    expect(db.get<{ c: number }>('SELECT COUNT(*) c FROM sessions WHERE id = ?', ['fresh'])?.c).toBe(1);
    expect(db.get<{ c: number }>('SELECT COUNT(*) c FROM agent_runs WHERE run_id = ?', ['r-old'])?.c).toBe(0);
    expect(db.get<{ c: number }>('SELECT COUNT(*) c FROM agent_runs WHERE run_id = ?', ['r-ghost'])?.c).toBe(0);
    expect(db.get<{ c: number }>('SELECT COUNT(*) c FROM agent_traces WHERE id = ?', ['t-old'])?.c).toBe(0);
    expect(result.prunedSessions).toBe(1);
    expect(result.prunedAuditRows).toBeGreaterThanOrEqual(4);
    db.close();
  });

  it('删除会话后 freelist 超阈值：VACUUM/incremental_vacuum 真正回收空间', () => {
    const db = freshDb();
    const now = Date.UTC(2026, 11, 3);
    const filler = 'x'.repeat(8_000);
    for (let i = 0; i < 300; i += 1) insertSession(db, `s${i}`, now, filler);
    db.run('DELETE FROM sessions');
    const before = freelistPages(db);
    expect(before).toBeGreaterThan(100);

    const svc = new DbMaintenanceService(db, { retentionDays: 0, vacuumMinFreelistPages: 1, log: () => undefined });
    const result = svc.runOnce(now);

    expect(result.checkpointed).toBe(true);
    expect(result.vacuumed).toBe(true);
    expect(result.freelistPages).toBeLessThan(before);
    db.close();
  });
});
