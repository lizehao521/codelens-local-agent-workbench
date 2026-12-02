/**
 * update-chain-evidence 判据：Update 维 r→π' 链路必须有判决溯源。
 *
 * 强化内核闭环：Improve(π) = π --Act--> τ --Judge--> r --Update--> π'。
 * Update 步骤把判决 r 并入 π'，每次修改产生新版本。
 * 关键约束：source_judgment 必须指向真实的判决 r（judge run id），
 * 不能是空、不能是自述通过、不能是「看起来不错」。
 *
 * 这是 Update 维的第一道判据——此前 53 题中 Update 维仅 1 题（agent-verify，已 done），
 * 守的是 Act 语义，不是 r→π' 链路语义。
 */
import { describe, expect, it } from 'vitest';
import { UpdateService } from '../../src/services/agent/update.service.js';
import { createDb } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import type { JudgeRunResult } from '../../src/judge/types.js';

/** 构造一个带 fail 判据的判决 r（Update 只从 fail 判据产生经验）。 */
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

/** 构造一个全 pass 的判决 r（Update 不产生经验、不产生版本）。 */
function passRun(runId: number): JudgeRunResult {
  return {
    runId,
    session_id: 'test-session',
    verdict: 'pass',
    score: 1,
    coverage: 1,
    executed: 1,
    total: 1,
    verdicts: [{ criterion: 'tool.success_rate', status: 'pass' as const, score: 1 }],
  };
}

describe('update-chain-evidence：r→π' + ' 链路必须有判决溯源', () => {
  it('applyFromJudge 从 fail 判决产生新版本，source_judgment 指向 judge run id', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const before = svc.currentVersion();
    const next = svc.applyFromJudge(failRun(7, ['tool.success_rate']), 7);
    expect(next).not.toBeNull();
    const after = svc.currentVersion();
    expect(after).toBe(before + 1);
    // source_judgment 必须指向 judge:run:7
    const versions = svc.listVersions();
    const row = versions.find((v) => v.version === after);
    expect(row?.sourceJudgment).toContain('judge:run:7');
    expect(row?.sourceJudgment).toContain('tool.success_rate');
  });

  it('全 pass 判决不产生版本（无 fail → 无经验 → 无 r→π' + ' 增量）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const before = svc.currentVersion();
    const next = svc.applyFromJudge(passRun(1), 1);
    expect(next).toBeNull();
    expect(svc.currentVersion()).toBe(before);
  });

  it('applyUpdate 带 sourceJudgment 时写入 source_judgment 字段', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const before = svc.currentVersion();
    svc.applyUpdate({ addLessons: ['lesson-a'] }, 'judge:run:42:loop.health');
    const after = svc.currentVersion();
    expect(after).toBe(before + 1);
    const row = svc.listVersions().find((v) => v.version === after);
    expect(row?.sourceJudgment).toBe('judge:run:42:loop.health');
  });

  it('applyUpdate 不带 sourceJudgment 时 source_judgment 为 null（不是自述通过）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['lesson-b'] });
    const row = svc.listVersions().at(-1);
    expect(row?.sourceJudgment).toBeNull();
  });

  it('rollback 产生新版本，source_judgment 留痕 rollback:from-vX-to-vY', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    svc.applyUpdate({ addLessons: ['lesson-1'] }, 'judge:run:1:c1');
    const v1 = svc.currentVersion();
    svc.applyUpdate({ addLessons: ['lesson-2'] }, 'judge:run:2:c2');
    const v2 = svc.currentVersion();
    // rollback 到 v1
    const rolled = svc.rollbackTo(v1);
    const v3 = svc.currentVersion();
    expect(v3).toBe(v2 + 1); // 版本号继续递增，不回退
    const row = svc.listVersions().find((v) => v.version === v3);
    expect(row?.sourceJudgment).toBe(`rollback:from-v${v2}-to-v${v1}`);
    // rollback 后的内容等于目标版本
    expect(rolled.lessons).toEqual(['lesson-1']);
  });
});