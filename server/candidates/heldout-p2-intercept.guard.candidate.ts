/**
 * P2 判据：π′ 独立评估拦截阶段 —— 钉住版本探针执行器 + heldout reject → 回滚。
 * 红基线：heldout-executor.ts / rollbackByVersion 未落地时 import 失败 → FAIL。
 * 依据：方案 §6-P2 + p1-tasks §C 边界解除。
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { JudgeRepository } from '../src/repositories/judge.repository.js';
import { UpdateService } from '../src/services/agent/update.service.js';
import { rollbackByVersion } from '../src/services/governance/crossgen-reconcile.js';
import { createPinnedProbeExecutor, createHeldoutShadow } from '../src/services/governance/heldout-executor.js';
import { createMonotonicApplyHookFromJudgeRepo } from '../src/services/governance/monotonic-gate.js';
import type { JudgeRunResult } from '../src/services/judge/types.js';

const failRun = (runId: number): JudgeRunResult => ({
  sessionId: 's', runId, verdict: 'fail', score: 0.2,
  verdicts: [{ layer: 'L1', criterion: 'tool.success_rate', status: 'fail' }],
} as unknown as JudgeRunResult);

describe('P2-1 钉住版本探针执行器', () => {
  it('版本不存在 → 抛错（进 U1）；正常版本产出三判据读数', async () => {
    const executor = createPinnedProbeExecutor({
      getVersion: (v) => (v === 1 ? { version: 1, lessons: ['L'], thresholds: {}, lessonStatus: {} } as never : undefined),
      chat: async () => ({
        content: '答案：2',
        toolCalls: [{ name: 'fs_read', arguments: '{"path":"a"}' }, { name: 'fs_write', arguments: 'bad-json' }],
        usage: { promptTokens: 10, completionTokens: 5 },
      }),
      assess: () => 0.7,
    });
    await expect(executor.run({ id: 'p', taskKind: 'analyze', message: 'q', criticalCriteria: ['x'], maxTokens: 64 }, 99))
      .rejects.toThrow(/POLICY_VERSION_NOT_FOUND/);
    const e = await executor.run({ id: 'p', taskKind: 'analyze', message: 'q', criticalCriteria: ['x'], maxTokens: 64 }, 1);
    expect(e.taskId).toBe('p');
    expect(e.toolSuccessRate).toBe(0.5); // 1/2 参数合法
    expect(e.terminal).toBe(true);
    expect(e.semanticScore).toBe(0.7);
    expect(e.tokensUsed).toBe(15);
  });

  it('assess 缺省走 ruleSemanticAssessor；异常时返回 null（U4 路径）', async () => {
    const executor = createPinnedProbeExecutor({
      getVersion: () => ({ version: 1, lessons: [], thresholds: {}, lessonStatus: {} } as never),
      chat: async () => ({ content: '2', toolCalls: [], usage: { promptTokens: 1, completionTokens: 1 } }),
    });
    const e = await executor.run({ id: 'p', taskKind: 'chat', message: '1+1 等于几？', criticalCriteria: ['x'], maxTokens: 64 }, 1);
    expect(e.toolSuccessRate).toBe(1); // 无工具调用记 1
    expect(typeof e.semanticScore === 'number' || e.semanticScore === null).toBe(true);
  });
});

describe('P2-2 rollbackByVersion（幂等回滚）', () => {
  it('目标仍是当前版 → 回滚到父版；已被覆盖/无父版/不存在 → 无动作', async () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const policy = new UpdateService(db, new JudgeRepository(db));
    policy.applyUpdate({ addLessons: ['基线'] }, 'run-0'); // v1
    policy.applyFromJudge(failRun(7), 7); // v2（来源 judge:run:7）
    expect(policy.currentVersion()).toBe(2);
    const r = rollbackByVersion({
      listVersions: () => policy.listVersions().map((x) => ({ ...x, sourceJudgment: null })),
      currentVersion: () => policy.currentVersion(),
      rollbackTo: (v) => policy.rollbackTo(v),
    }, 2);
    expect(r.rolledBack).toBe(true);
    expect(policy.currentVersion()).toBe(3); // 只前滚
    expect(policy.getPolicy().lessons.join()).not.toContain('工具调用成功率偏低');
    // 幂等：再次按 v2 回滚 → 已被覆盖，无动作
    const again = rollbackByVersion({
      listVersions: () => policy.listVersions().map((x) => ({ ...x, sourceJudgment: null })),
      currentVersion: () => policy.currentVersion(),
      rollbackTo: (v) => policy.rollbackTo(v),
    }, 2);
    expect(again.rolledBack).toBe(false);
  });
});

describe('P2-3 enforce 两阶段：细判 reject → 回滚 π′', () => {
  function setup(heldoutVerdict: 'accept' | 'reject' | 'undecidable') {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const policy = new UpdateService(db, new JudgeRepository(db));
    policy.applyUpdate({ addLessons: ['基线'] }, 'run-0');
    const evaluations: number[] = [];
    const hook = createMonotonicApplyHookFromJudgeRepo(policy, {
      listRuns: () => [], listVerdicts: () => [],
    }, {
      mode: 'enforce',
      heldout: {
        shadowEvaluate: async (input) => {
          evaluations.push(input.candidateVersion);
          return { verdict: heldoutVerdict };
        },
      },
    });
    return { policy, hook, evaluations };
  }

  it('reject → 异步回滚到父版（版本号只前滚），且细判已触发', async () => {
    const { policy, hook, evaluations } = setup('reject');
    hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    expect(policy.currentVersion()).toBe(2); // π′ 已采纳
    await new Promise((r) => setTimeout(r, 5)); // 等异步细判
    expect(evaluations).toEqual([2]);
    expect(policy.currentVersion()).toBe(3); // 回滚 = 前滚新版本
    expect(policy.getPolicy().lessons.join()).not.toContain('工具调用成功率偏低');
  });

  it('accept → 保留 π′；undecidable → fail-open 保留 π′', async () => {
    for (const verdict of ['accept', 'undecidable'] as const) {
      const { policy, hook, evaluations } = setup(verdict);
      hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
      await new Promise((r) => setTimeout(r, 5));
      expect(evaluations).toEqual([2]);
      expect(policy.currentVersion()).toBe(2); // 未回滚
    }
  });

  it('observe 模式不触发细判（零副作用红线）', async () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const policy = new UpdateService(db, new JudgeRepository(db));
    policy.applyUpdate({ addLessons: ['基线'] }, 'run-0');
    const evaluations: number[] = [];
    const hook = createMonotonicApplyHookFromJudgeRepo(policy, {
      listRuns: () => [], listVerdicts: () => [],
    }, {
      mode: 'observe',
      heldout: { shadowEvaluate: async (i) => { evaluations.push(i.candidateVersion); return { verdict: 'reject' }; } },
    });
    hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    await new Promise((r) => setTimeout(r, 5));
    expect(evaluations).toEqual([]);
  });
});

describe('P2-5 组合根装配', () => {
  it('HELDOUT_SHADOW 未开 → undefined；开启且无 key → 执行器显式抛错（U1 fail-open）', async () => {
    const db = createDb(':memory:');
    const policy = { getVersion: () => undefined };
    const adapter = { chat: async () => ({}) };
    process.env.HELDOUT_SHADOW = '1';
    try {
      const svc = createHeldoutShadow(db as never, policy, adapter as never, { apiKey: '' });
      expect(svc).toBeTruthy();
      const rec = await svc!.evaluate({ judgeRunId: 1, candidateVersion: 1, baseVersion: 0 });
      expect(rec.verdict).toBe('undecidable');
      expect(rec.reason).toMatch(/HELDOUT_U1/);
    } finally {
      delete process.env.HELDOUT_SHADOW;
    }
    expect(createHeldoutShadow(db as never, policy, adapter as never)).toBeUndefined();
  });
});
