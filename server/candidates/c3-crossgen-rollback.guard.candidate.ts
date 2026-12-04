/**
 * C3 判据：跨代两阶段对账（候选两阶段提交）。
 *
 * 语义（D-57）：π' 先采纳，等跨代四态判决回来再定去留——
 * 最近一条 `judge:run:<id>` 来源的版本若仍是当前版，而该 run 的跨代判决为
 * not_improved / refused → 回滚到父版本（回滚本身产生可审计的新版本）；
 * improved / undecidable / 无判决 → 保留。
 *
 * 红基线：reconcileCrossGenerationRollback 未落地时 import 失败 → FAIL。
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { JudgeRepository } from '../src/repositories/judge.repository.js';
import { UpdateService } from '../src/services/agent/update.service.js';
import { createMonotonicApplyHookFromJudgeRepo } from '../src/services/governance/monotonic-gate.js';
import type { JudgeRunResult } from '../src/services/judge/types.js';

let db: Db;
let policy: UpdateService;

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  policy = new UpdateService(db, new JudgeRepository(db));
});

const failRun = (runId: number): JudgeRunResult => ({
  sessionId: 's',
  runId,
  verdict: 'fail',
  score: 0.2,
  verdicts: [{ layer: 'L1', criterion: 'tool.success_rate', status: 'fail' }],
} as unknown as JudgeRunResult);

describe('C3 reconcileCrossGenerationRollback', () => {
  it('improved → 保留 π′（不回滚）', () => {
    policy.applyFromJudge(failRun(7), 7);
    const r = policy.reconcileCrossGenerationRollback(() => 'improved');
    expect(r.rolledBack).toBe(false);
    expect(r.verdict).toBe('improved');
  });

  it('not_improved 且该版仍是当前版 → 回滚到父版（版本号继续前滚）', () => {
    policy.applyUpdate({ addLessons: ['基线经验'] }, 'run-0'); // v1
    const before = policy.currentVersion();
    policy.applyFromJudge(failRun(7), 7); // v2，来源 judge:run:7
    expect(policy.getPolicy().lessons.join('\n')).toContain('此前任务中工具调用成功率偏低');
    const r = policy.reconcileCrossGenerationRollback(() => 'not_improved');
    expect(r.rolledBack).toBe(true);
    expect(r.judgeRunId).toBe(7);
    // 回滚后内容回到 v1（不含教训），版本号只前滚
    expect(policy.getPolicy().lessons.join('\n')).not.toContain('此前任务中工具调用成功率偏低');
    expect(policy.currentVersion()).toBeGreaterThan(before + 1);
  });

  it('refused 同样回滚；undecidable 保留', () => {
    policy.applyUpdate({ addLessons: ['基线经验'] }, 'run-0'); // v1 父版
    policy.applyFromJudge(failRun(8), 8); // v2
    expect(policy.reconcileCrossGenerationRollback(() => 'undecidable').rolledBack).toBe(false);
    expect(policy.reconcileCrossGenerationRollback(() => 'refused').rolledBack).toBe(true);
    expect(policy.getPolicy().lessons.join('\n')).not.toContain('此前任务中工具调用成功率偏低');
  });

  it('已被后续版本覆盖 → 不回滚（只动最后一条判决来源的版本）', () => {
    policy.applyFromJudge(failRun(7), 7);
    policy.applyUpdate({ addLessons: ['后续经验'] }, 'run-9'); // 覆盖
    const r = policy.reconcileCrossGenerationRollback(() => 'not_improved');
    expect(r.rolledBack).toBe(false);
    expect(policy.getPolicy().lessons).toContain('后续经验');
  });

  it('无判决来源的版本 → 无动作', () => {
    policy.applyUpdate({ addLessons: ['A'] }, 'manual');
    expect(policy.reconcileCrossGenerationRollback(() => 'not_improved').rolledBack).toBe(false);
  });
});

describe('C3 两阶段对账接入 hook', () => {
  const judgeRepo = {
    listRuns: () => [],
    listVerdicts: () => [],
  };

  it('enforce + rsi → 先对账再处理本次增量', () => {
    const calls: string[] = [];
    policy.applyFromJudge(failRun(7), 7);
    const stub = {
      getPolicy: () => policy.getPolicy(),
      currentVersion: () => policy.currentVersion(),
      lessonsFor: (run: JudgeRunResult) => policy.lessonsFor(run),
      applyFromJudge: (run: JudgeRunResult, id: number) => policy.applyFromJudge(run, id),
      reconcileCrossGenerationRollback: (fn: (id: number) => string | null) => {
        calls.push(`reconcile:${fn(7)}`);
        return { rolledBack: false };
      },
    };
    const hook = createMonotonicApplyHookFromJudgeRepo(stub, judgeRepo, {
      mode: 'enforce',
      rsi: { verdictForRun: () => 'not_improved' },
    });
    hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    expect(calls).toEqual(['reconcile:not_improved']);
  });

  it('observe 模式零副作用：不触发对账', () => {
    let reconciled = 0;
    const stub = {
      getPolicy: () => policy.getPolicy(),
      currentVersion: () => policy.currentVersion(),
      lessonsFor: (run: JudgeRunResult) => policy.lessonsFor(run),
      applyFromJudge: (run: JudgeRunResult, id: number) => policy.applyFromJudge(run, id),
      reconcileCrossGenerationRollback: () => { reconciled++; return { rolledBack: false }; },
    };
    const hook = createMonotonicApplyHookFromJudgeRepo(stub, judgeRepo, {
      mode: 'observe',
      rsi: { verdictForRun: () => 'not_improved' },
    });
    hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    expect(reconciled).toBe(0);
  });
});

describe('C4 双开 finding 固化', () => {
  it('F1：历史基线必须排除当前 run（judge 已落库本轮 verdicts）', async () => {
    const { historyScores } = await import('../src/services/governance/monotonic-gate.js');
    let excluded = -1;
    const stub = {
      getPolicy: () => policy.getPolicy(),
      currentVersion: () => policy.currentVersion(),
      lessonsFor: (run: JudgeRunResult) => policy.lessonsFor(run),
      applyFromJudge: (run: JudgeRunResult, id: number) => policy.applyFromJudge(run, id),
    };
    const judgeRepo = {
      listRuns: () => [{ id: 1 }, { id: 2 }, { id: 9 }], // 9 = 当前 run
      listVerdicts: (id: number) => [{ layer: 'L1', criterion: 'tool.success_rate', status: id === 9 ? 'fail' : 'pass' }] as never,
    };
    const hook = createMonotonicApplyHookFromJudgeRepo(stub, judgeRepo, {
      mode: 'enforce',
      criticalCriteria: new Set(['tool.success_rate']),
    });
    // 若不排除 run 9：base=(1+1+0)/3≈0.67，本次 0 不够显著回归 → 误放行；
    // 排除后 base=1.0，本次 0 → 必须隔离。
    const r = hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    expect(r).toBeNull();
    expect(excluded).toBe(-1);
    void historyScores;
  });

  it('F2：裸 `judge:run:<id>`（无尾冒号）来源同样参与对账', async () => {
    const { reconcileCrossGenerationRollback } = await import('../src/services/governance/crossgen-reconcile.js');
    const r = reconcileCrossGenerationRollback({
      listVersions: () => [{ version: 1, parentVersion: 0, sourceJudgment: 'x' }, { version: 2, parentVersion: 1, sourceJudgment: 'judge:run:7' }],
      currentVersion: () => 2,
      rollbackTo: () => undefined,
    }, () => 'not_improved');
    expect(r.rolledBack).toBe(true);
    expect(r.judgeRunId).toBe(7);
  });
});
