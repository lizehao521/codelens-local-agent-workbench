/**
 * C1 声明：Act 维——stale run reaper 的纯选择与 DB 收尾自证判据。
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../../repositories/db.js';
import {
  DEFAULT_STALE_RUN_GRACE_MS,
  reapStaleRunningRuns,
  selectStaleRunIds,
  type RunningRunRow,
} from './stale-run-reaper.js';

const HOUR = 60 * 60 * 1000;
const now = 1_800_000_000_000;
const row = (id: string, ageMs: number): RunningRunRow => ({
  run_id: id,
  started_at: now - ageMs,
  state_json: JSON.stringify({ runId: id, status: 'running' }),
});

describe('stale-run-reaper · selectStaleRunIds', () => {
  it('超过 6h 的 running 才选中', () => {
    const ids = selectStaleRunIds([row('old', 7 * HOUR), row('fresh', HOUR)], now);
    expect(ids).toEqual(['old']);
  });

  it('恰好 6h 边界选中', () => {
    expect(selectStaleRunIds([row('edge', DEFAULT_STALE_RUN_GRACE_MS)], now)).toEqual(['edge']);
  });

  it('started_at 非法时 fail-closed', () => {
    const bad = { run_id: 'bad', started_at: Number.NaN, state_json: null };
    expect(selectStaleRunIds([bad], now)).toEqual([]);
  });
});

describe('stale-run-reaper · reapStaleRunningRuns', () => {
  it('只收尾 stale，不动 fresh', () => {
    const db = createDb(':memory:');
    db.exec('CREATE TABLE agent_runs (run_id TEXT PRIMARY KEY, started_at INTEGER, status TEXT, ended_at INTEGER, state_json TEXT)');
    db.run("INSERT INTO agent_runs VALUES ('old', ?, 'running', NULL, ?)", [now - 7 * HOUR, JSON.stringify({ runId: 'old', status: 'running' })]);
    db.run("INSERT INTO agent_runs VALUES ('fresh', ?, 'running', NULL, ?)", [now - HOUR, JSON.stringify({ runId: 'fresh', status: 'running' })]);

    expect(reapStaleRunningRuns(db, now)).toBe(1);
    const old = db.get<{ status: string; ended_at: number; state_json: string }>("SELECT status, ended_at, state_json FROM agent_runs WHERE run_id = 'old'");
    const fresh = db.get<{ status: string }>("SELECT status FROM agent_runs WHERE run_id = 'fresh'");
    expect(old?.status).toBe('aborted');
    expect(old?.ended_at).toBe(now);
    expect(JSON.parse(String(old?.state_json)).finishReason).toBe('aborted');
    expect(fresh?.status).toBe('running');
    db.close();
  });

  it('没有 stale 时不写库', () => {
    const db = createDb(':memory:');
    db.exec('CREATE TABLE agent_runs (run_id TEXT PRIMARY KEY, started_at INTEGER, status TEXT, ended_at INTEGER, state_json TEXT)');
    db.run("INSERT INTO agent_runs VALUES ('fresh', ?, 'running', NULL, NULL)", [now - HOUR]);
    expect(reapStaleRunningRuns(db, now)).toBe(0);
    db.close();
  });
});