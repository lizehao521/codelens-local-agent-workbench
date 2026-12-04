/**
 * P1 判据：π′ 独立评估观测阶段（heldout-service）。
 * 红基线：heldout-service.ts / heldout-probe-tasks.ts 未落地时 import 失败 → FAIL。
 * 依据：codelens-pi-heldout-p1-tasks.md §A fail-open 细则 + §B 任务验收列。
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import {
  HeldoutRepository, HeldoutService, scoreProbeExecutions,
  type ProbeExecution, type ProbeTask, type HeldoutRunRecord,
} from '../src/services/governance/heldout-service.js';
import { DEFAULT_PROBE_TASKS } from '../src/services/governance/heldout-probe-tasks.js';

const db = () => {
  const d = createDb(':memory:');
  d.exec('CREATE TABLE IF NOT EXISTS probe_marker (x)'); // 占位，DDL 由 repo 自管
  return d;
};

const exec = (taskId: string, over: Partial<ProbeExecution> = {}): ProbeExecution => ({
  taskId, toolSuccessRate: 1, terminal: true, semanticScore: 0.8, tokensUsed: 100, ...over,
});

function makeService(opts?: {
  runs?: Record<number, ProbeExecution>;
  failFor?: number;
  failAll?: boolean;
  budget?: number;
  tasks?: ProbeTask[];
}) {
  const repo = new HeldoutRepository(db() as never);
  const calls: string[] = [];
  const svc = new HeldoutService({
    repo,
    tasks: opts?.tasks ?? DEFAULT_PROBE_TASKS.map((t) => ({ ...t })),
    budgetTokens: opts?.budget ?? 2000,
    probeTimeoutMs: 1000,
    executor: {
      run: async (task, version) => {
        calls.push(`${version}:${task.id}`);
        if (opts?.failAll || opts?.failFor === version) throw new Error('upstream down');
        return opts?.runs?.[version] ?? exec(task.id, {
          toolSuccessRate: version === 2 ? 0.9 : 0.5,
          semanticScore: version === 2 ? 0.9 : 0.5,
        });
      },
    },
    onDecision: (i) => calls.push(`decision:${i.verdict}:${i.reason}`),
  });
  return { svc, repo, calls };
}

describe('P1-2 DDL 与仓储', () => {
  it('重复初始化幂等；记录可按 candidate_version 取回', async () => {
    const d = db();
    const repo = new HeldoutRepository(d as never);
    const again = new HeldoutRepository(d as never); // 幂等
    expect(again).toBeTruthy();
    const rec: HeldoutRunRecord = {
      judgeRunId: 7, candidateVersion: 3, baseVersion: 2,
      scores: { base: { a: 1 }, candidate: { a: 0.5 } }, verdict: 'reject', reason: 'CRITICAL_REGRESSION:a', createdAt: 1,
    };
    repo.insert(rec);
    expect(repo.findByCandidate(3)?.reason).toBe('CRITICAL_REGRESSION:a');
    expect(repo.findByCandidate(99)).toBeUndefined();
  });
});

describe('P1-3 打分器', () => {
  it('三判据键集对齐、探针取均值、分数 clamp', () => {
    const s = scoreProbeExecutions(
      [exec('t', { toolSuccessRate: 0.5, semanticScore: 1 }), exec('t', { toolSuccessRate: 1, semanticScore: 0 })],
      [exec('t', { toolSuccessRate: 2, semanticScore: -1, terminal: false })], // 越界值 clamp
    );
    expect(s.base['tool.success_rate']).toBeCloseTo(0.75);
    expect(s.base['semantic.completion']).toBeCloseTo(0.5);
    expect(s.candidate['tool.success_rate']).toBe(1); // 2 → clamp 1
    expect(s.candidate['semantic.completion']).toBe(0); // -1 → clamp 0
    expect(s.candidate['task.terminal']).toBe(0);
    expect(Object.keys(s.base).sort()).toEqual(Object.keys(s.candidate).sort());
  });

  it('空执行侧 → 全 0（键集仍对齐，不炸）', () => {
    const s = scoreProbeExecutions([], [exec('t')]);
    expect(s.base['tool.success_rate']).toBe(0);
    expect(Object.keys(s.base)).toEqual(Object.keys(s.candidate));
  });
});

describe('P1-4 evaluate + fail-open（§A 细则）', () => {
  it('candidate 分数更高且 critical 不回归 → accept', async () => {
    const { svc, calls } = makeService();
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('accept');
    expect(r.reason).toBe('MONOTONIC_IMPROVEMENT');
    expect(calls.some((c) => c.startsWith('decision:accept'))).toBe(true);
  });

  it('critical 回归 → reject（正常拦截，不是 undecidable）', async () => {
    const { svc } = makeService({
      runs: {
        1: exec('t'),
        2: exec('t', { toolSuccessRate: 0 }), // tool.success_rate 是 critical
      },
    });
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('reject');
    expect(r.reason).toMatch(/^CRITICAL_REGRESSION:tool\.success_rate/);
    expect(r.scores).not.toBeNull();
  });

  it('U1 探针异常 → undecidable（fail-open：scores=null、reason 带 U1）', async () => {
    const { svc } = makeService({ failFor: 2 });
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('undecidable');
    expect(r.reason).toBe('HELDOUT_U1_PROBE_ERROR');
    expect(r.scores).toBeNull();
  });

  it('U2 预算闸 → undecidable（超预算即停）', async () => {
    const { svc } = makeService({ budget: 50 }); // 单探针 token 100×2 一上来就超
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('undecidable');
    expect(r.reason).toBe('HELDOUT_U2_BUDGET');
  });

  it('U4 评估器不可用（semanticScore=null）→ undecidable', async () => {
    const { svc } = makeService({
      runs: { 1: exec('t', { semanticScore: null }), 2: exec('t', { semanticScore: null }) },
    });
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(r.verdict).toBe('undecidable');
    expect(r.reason).toBe('HELDOUT_U4_ASSESSOR');
  });

  it('幂等（A.5）：同版本二次 evaluate 不重复执行、返回首条记录', async () => {
    const { svc, calls } = makeService();
    const first = await svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    const n = calls.length;
    const second = await svc.evaluate({ judgeRunId: 2, candidateVersion: 2, baseVersion: 1 });
    expect(second.verdict).toBe(first.verdict);
    expect(calls.length).toBe(n); // 没有再跑探针
  });

  it('A.4：连续 5 次 undecidable 后 reason 带 degraded 标记', async () => {
    const { svc } = makeService({ failAll: true });
    for (let v = 2; v <= 6; v++) {
      const r = await svc.evaluate({ judgeRunId: v, candidateVersion: v, baseVersion: 1 });
      expect(r.verdict).toBe('undecidable');
    }
    const last = await svc.evaluate({ judgeRunId: 7, candidateVersion: 7, baseVersion: 1 });
    expect(last.reason).toContain(':degraded');
  });
});

describe('P1-5 固定探针集', () => {
  it('3 个探针均带 id/kind/critical/budget≤256', () => {
    expect(DEFAULT_PROBE_TASKS.length).toBe(3);
    for (const t of DEFAULT_PROBE_TASKS) {
      expect(t.id).toBeTruthy();
      expect(t.criticalCriteria.length).toBeGreaterThan(0);
      expect(t.maxTokens).toBeLessThanOrEqual(256);
    }
  });
});
