/**
 * policy-version-monotonic 判据：π 版本号必须单调递增，回滚必须留痕。
 *
 * 强化内核：π 是唯一允许自修改的表面，每次修改产生新版本（append-only，不 DELETE）。
 * 版本号单调递增是「可审计、可回滚」的机械保证——如果版本号能回退或跳号，
 * 回滚与事后评估都会失真。
 *
 * 关键约束：
 * 1. insertVersion 的 version = 当前最大 + 1（单调递增由 repo 保证）
 * 2. rollback 不删除历史，而是追加一个内容等于目标版本的新版本
 * 3. 每个版本的 source_judgment 必须可追溯
 */
import { describe, expect, it } from 'vitest';
import { UpdateService } from '../../src/services/agent/update.service.js';
import { createDb } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import type { JudgeRunResult } from '../../src/judge/types.js';

function failRun(runId: number, criteria: string[]): JudgeRunResult {
  return {
    runId,
    session_id: 'test-session',
    verdict: 'fail',
    score: 0,
    coverage: 1,
    executed: 1,
    total: 1,
    verdicts: criteria.map((c) => ({ criterion: c, status: 'fail' as const, score: 0 })),
  };
}

describe('policy-version-monotonic：版本号单调递增 + 回滚留痕', () => {
  it('连续 applyUpdate 版本号严格递增 1,2,3,...', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const versions: number[] = [];
    for (let i = 0; i < 5; i++) {
      svc.applyUpdate({ addLessons: [`lesson-${i}`] }, `judge:run:${i}:c`);
      versions.push(svc.currentVersion());
    }
    expect(versions).toEqual([1, 2, 3, 4, 5]);
  });

  it('rollback 后版本号继续递增，不回退到历史版本号', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['a'] }, 'judge:run:1:c');
    svc.applyUpdate({ addLessons: ['b'] }, 'judge:run:2:c');
    const v2 = svc.currentVersion();
    svc.rollbackTo(1);
    const v3 = svc.currentVersion();
    expect(v3).toBe(v2 + 1); // 不回退
    expect(v3).toBeGreaterThan(v2);
  });

  it('rollback 不删除历史版本：listVersions 仍包含所有版本', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['a'] }, 'judge:run:1:c');
    svc.applyUpdate({ addLessons: ['b'] }, 'judge:run:2:c');
    svc.rollbackTo(1);
    const all = svc.listVersions();
    // 3 个版本都在（v1, v2, v3=rollback），没有 DELETE
    expect(all.length).toBe(3);
    expect(all.map((v) => v.version)).toEqual([1, 2, 3]);
  });

  it('rollback 到当前版本是 no-op（不产生新版本）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['a'] }, 'judge:run:1:c');
    const v1 = svc.currentVersion();
    const rolled = svc.rollbackTo(v1);
    expect(svc.currentVersion()).toBe(v1); // 版本号不变
    expect(rolled.lessons).toEqual(['a']);
    expect(svc.listVersions().length).toBe(1); // 没有新增行
  });

  it('rollback 到不存在的版本抛 POLICY_VERSION_NOT_FOUND', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    expect(() => svc.rollbackTo(999)).toThrow('POLICY_VERSION_NOT_FOUND');
  });

  it('每个版本都有 parent_version 链（v1 的 parent=0 表示无父）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['a'] }, 'judge:run:1:c');
    svc.applyUpdate({ addLessons: ['b'] }, 'judge:run:2:c');
    svc.applyUpdate({ addLessons: ['c'] }, 'judge:run:3:c');
    const all = svc.listVersions();
    // v1 的 parent_version = 0（getCurrent().version 初始为 0，作为 parent 写入）
    expect(all[0]!.parentVersion).toBe(0);
    expect(all[1]!.parentVersion).toBe(1); // v2 父 = v1
    expect(all[2]!.parentVersion).toBe(2); // v3 父 = v2
  });

  it('applyFromJudge 从 fail 判决产生的版本 source_judgment 含 judge run id', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyFromJudge(failRun(11, ['loop.health']), 11);
    const row = svc.listVersions().at(-1);
    expect(row?.sourceJudgment).toContain('judge:run:11');
    expect(row?.sourceJudgment).toContain('loop.health');
  });
});