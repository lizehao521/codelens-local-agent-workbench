/**
 * G1/G2/G3 判据：A.4 窗口率降级、有 key 真实探针口映射、探针轮换。
 * 红基线：isDegraded/selectProbeTasks/映射逻辑未落地时 FAIL。
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import { HeldoutRepository, HeldoutService, type ProbeTask } from '../src/services/governance/heldout-service.js';
import { DEFAULT_PROBE_TASKS, selectProbeTasks } from '../src/services/governance/heldout-probe-tasks.js';
import { createHeldoutShadow } from '../src/services/governance/heldout-executor.js';
import { createMonotonicApplyHookFromJudgeRepo } from '../src/services/governance/monotonic-gate.js';
import { UpdateService } from '../src/services/agent/update.service.js';
import { JudgeRepository } from '../src/repositories/judge.repository.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import type { JudgeRunResult } from '../src/services/judge/types.js';

const failRun = (runId: number): JudgeRunResult => ({
  sessionId: 's', runId, verdict: 'fail', score: 0.2,
  verdicts: [{ layer: 'L1', criterion: 'tool.success_rate', status: 'fail' }],
} as unknown as JudgeRunResult);

describe('G1 A.4 窗口率降级', () => {
  function svc(verdicts: ('undecidable' | 'accept')[]) {
    const repo = new HeldoutRepository(createDb(':memory:') as never);
    let i = 0;
    return new HeldoutService({
      repo,
      tasks: DEFAULT_PROBE_TASKS.map((t) => ({ ...t })),
      executor: {
        run: async () => ({
          taskId: 't', toolSuccessRate: 1, terminal: true,
          semanticScore: verdicts[i++] === 'undecidable' ? null : 0.9, tokensUsed: 1,
        }),
      },
    });
  }

  it('窗口 ≥5 且 undecidable 率 > 30% → isDegraded；连续 accept 后不降级', async () => {
    const s = svc(['undecidable', 'undecidable', 'accept', 'undecidable', 'accept']);
    for (let v = 1; v <= 5; v++) await s.evaluate({ judgeRunId: v, candidateVersion: v, baseVersion: 0 });
    expect(s.isDegraded()).toBe(true); // 3/5 = 60%
    const s2 = svc(['accept', 'accept', 'accept', 'accept', 'accept']);
    for (let v = 1; v <= 5; v++) await s2.evaluate({ judgeRunId: v, candidateVersion: v, baseVersion: 0 });
    expect(s2.isDegraded()).toBe(false);
  });

  it('降级时 reject 不回滚（细判降为纯观测）', async () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const policy = new UpdateService(db, new JudgeRepository(db));
    policy.applyUpdate({ addLessons: ['基线'] }, 'run-0');
    let rolledBack = 0;
    const hook = createMonotonicApplyHookFromJudgeRepo(policy, { listRuns: () => [], listVerdicts: () => [] }, {
      mode: 'enforce',
      heldout: {
        shadowEvaluate: async () => ({ verdict: 'reject' }),
        isDegraded: () => true,
      },
    });
    hook({ applyFromJudge: () => null }, failRun(9) as never, 9);
    await new Promise((r) => setTimeout(r, 5));
    expect(policy.currentVersion()).toBe(2); // 未回滚（降级=纯观测）
    void rolledBack;
  });
});

describe('G2 有 key 真实探针口映射', () => {
  it('adapter 参数（model/baseUrl/温度0）与结果映射（arguments→ok、usage→tokens）', async () => {
    process.env.HELDOUT_SHADOW = '1';
    try {
      const calls: Array<{ model: string; baseUrl: string; temperature: number }> = [];
      let nth = 0; // 每个探针两次调用：先 base 后 candidate（evaluate 内 Promise.all 顺序发起）
      const svc = createHeldoutShadow(
        createDb(':memory:') as never,
        { getVersion: () => ({ version: 1, lessons: [], thresholds: {}, lessonStatus: {} } as never) },
        {
          chat: async (p) => {
            calls.push({ model: (p as { model: string }).model, baseUrl: (p as { baseUrl: string }).baseUrl, temperature: (p as { temperature: number }).temperature });
            const isCandidate = nth++ % 2 === 1;
            return {
              content: '答',
              toolCalls: isCandidate
                ? [{ name: 'fs_read', arguments: '{"path":"a"}' }, { name: 'fs_write', arguments: '{"path":"b"}' }]
                : [{ name: 'fs_read', arguments: '{"path":"a"}' }, { name: 'fs_write', arguments: 'nope' }],
              usage: { promptTokens: 10, completionTokens: 5 },
            };
          },
        },
        { apiKey: 'k-test', model: 'probe-model', baseUrl: 'http://probe.local' },
      );
      const rec = await svc!.evaluate({ judgeRunId: 1, candidateVersion: 1, baseVersion: 0 });
      expect(calls[0]?.model).toBe('probe-model');
      expect(calls[0]?.baseUrl).toBe('http://probe.local');
      expect(calls[0]?.temperature).toBe(0);
      expect(rec.verdict).toBe('accept'); // 基线 0 分 vs 候选 >0
      expect(rec.scores?.candidate['tool.success_rate']).toBe(1); // 候选侧 2/2 可解析
      expect(rec.scores?.base['tool.success_rate']).toBe(0.5); // 基线侧 1/2
    } finally {
      delete process.env.HELDOUT_SHADOW;
    }
  });
});

describe('G3 探针轮换', () => {
  const corpus: ProbeTask[] = Array.from({ length: 6 }, (_, i) => ({
    id: `c${i}`, taskKind: 'chat', message: `m${i}`, criticalCriteria: ['x'], maxTokens: 64,
  }));

  it('同种子同集、可复现；n 上限与空语料安全', () => {
    expect(selectProbeTasks(corpus, 42, 2).map((t) => t.id))
      .toEqual(selectProbeTasks(corpus, 42, 2).map((t) => t.id));
    expect(selectProbeTasks(corpus, 42, 2).length).toBe(2);
    expect(selectProbeTasks([], 42, 2)).toEqual([]);
    expect(selectProbeTasks(corpus, 42, 99).length).toBe(6);
  });

  it('不同种子大概率换血（LCM 遍历性粗验）', () => {
    const a = selectProbeTasks(corpus, 1, 2).map((t) => t.id).join();
    const b = selectProbeTasks(corpus, 999, 2).map((t) => t.id).join();
    expect(a !== b || corpus.length <= 2).toBe(true);
  });
});

describe('G5 双开 finding 固化（A 端 F-1/F-2/F-7/F-8/F-10）', () => {
  const mk = (sem: number | null, over?: { critical?: string[] }) => {
    const repo = new HeldoutRepository(createDb(':memory:') as never);
    return new HeldoutService({
      repo,
      tasks: [{ id: 't', taskKind: 'chat', message: 'm', criticalCriteria: over?.critical ?? ['tool.success_rate'], maxTokens: 100 }],
      executor: {
        run: async (_t, v) => ({
          taskId: 't', toolSuccessRate: v === 2 ? 1 : 0.5, terminal: true,
          semanticScore: sem, tokensUsed: 50, maxTokens: 100,
        }),
      },
    });
  };

  it('F-8：无 critical 回归但总分持平/略降 → accept（中性 π′ 不得被回滚）', async () => {
    const repo = new HeldoutRepository(createDb(':memory:') as never);
    const flat = new HeldoutService({
      repo,
      tasks: [{ id: 't', taskKind: 'chat', message: 'm', criticalCriteria: ['tool.success_rate'], maxTokens: 100 }],
      executor: {
        run: async () => ({ taskId: 't', toolSuccessRate: 0.5, terminal: true, semanticScore: 0.5, tokensUsed: 50, maxTokens: 100 }),
      },
    });
    const s = flat; // 双侧完全相同 → 持平
    const r = await s.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('accept');
    expect(r.reason).toBe('ACCEPT_NO_CRITICAL_REGRESSION');
  });

  it('F-10：semanticScore=NaN → U4 undecidable（不得按 0 分误判候选差）', async () => {
    const s = mk(Number.NaN);
    const r = await s.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('undecidable');
    expect(r.reason).toBe('HELDOUT_U4_ASSESSOR');
  });

  it('F-7：critical 判据不在打分键集 → U5（关键判据门不得静默失效）', async () => {
    const s = mk(0.5, { critical: ['loop.health'] });
    const r = await s.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('undecidable');
    expect(r.reason).toMatch(/^HELDOUT_U5_KEYSET:unscored-critical:loop\.health/);
  });

  it('F-2：undecidable 不幂等锁死（可重评），accept/reject 才锁', async () => {
    const repo = new HeldoutRepository(createDb(':memory:') as never);
    let nth = 0;
    const s = new HeldoutService({
      repo,
      tasks: [{ id: 't', taskKind: 'chat', message: 'm', criticalCriteria: ['tool.success_rate'], maxTokens: 100 }],
      executor: {
        run: async () => ({
          taskId: 't', toolSuccessRate: 1, terminal: true,
          semanticScore: nth++ < 2 ? null : 0.9, tokensUsed: 5, maxTokens: 100, // 首评两侧 null → U4
        }),
      },
    });
    const first = await s.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(first.verdict).toBe('undecidable');
    const again = await s.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(again.verdict).toBe('accept'); // 重评成功
  });

  it('F-1：回滚目标跳过已判 reject 的祖先（不把坏 π′ 装回）', async () => {
    const { rollbackByVersion } = await import('../src/services/governance/crossgen-reconcile.js');
    const rolledTo: number[] = [];
    const r = rollbackByVersion({
      listVersions: () => [
        { version: 1, parentVersion: 0, sourceJudgment: null },
        { version: 2, parentVersion: 1, sourceJudgment: null },
        { version: 3, parentVersion: 2, sourceJudgment: null },
      ],
      currentVersion: () => 3,
      rollbackTo: (v) => { rolledTo.push(v); },
    }, 3, { isRejectedVersion: (v) => v === 2 }); // v2 已判坏 → 须跳到 v1
    expect(r.rolledBack).toBe(true);
    expect(rolledTo).toEqual([1]);
  });
});
