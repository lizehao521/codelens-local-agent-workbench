/**
 * A-121 / A-13 「接入真实调用点」落地判据（接线任务 D-52）。
 *
 * 红基线：接线装配层 monotonic-gate.ts / orchestration-gate.ts 未落地时 import 失败 → FAIL。
 * 落地后全绿：① a121 gate 在 judge→π' 采纳点做单调判定；② a13 编排/资源内核被装配层
 * 真实引用并在 DAG/资源链路上执行。
 *
 * 红线：不改 tests/、不改 CI 判据基线；本判据仅放 candidates/，promote 需单独授权。
 */
import { describe, expect, it } from 'vitest';
import {
  applyMonotonicGate, isMonotonicRejected, verdictsToScores, buildHeldout,
  createMonotonicApplyHook,
  type MonotonicGateContext,
} from '../src/services/governance/monotonic-gate.js';
import { acceptCandidate, buildCandidate } from '../src/services/governance/monotonic-accept.js';
import {
  assertDAG, governancePort, assembleResources, retrieveMemory,
} from '../src/services/governance/orchestration-gate.js';
import type { CriterionVerdict } from '../src/services/judge/types.js';
import type { MemoryTier, RetrievalBudget } from '../src/services/governance/resource-memory.js';

const v = (criterion: string, status: 'pass' | 'fail' | 'unexec', score?: number): CriterionVerdict =>
  ({ layer: 'L1', criterion, status, ...(score !== undefined ? { score } : {}) });

describe('A-121 接线 · applyMonotonicGate 真实采纳点', () => {
  const basePolicy = { version: 3, thresholds: { minToolSuccessRate: 0.6 }, lessons: ['L1'] };
  const edits = { addedLessons: ['L2'], thresholdDeltas: {} };
  const ctx = (base: Record<string, number>, cand: Record<string, number>, crit = new Set(['tool.success_rate'])): MonotonicGateContext => ({
    basePolicy, edits, judgeRunId: 7,
    heldout: { base, candidate: cand }, criticalCriteria: crit,
  });

  it('无 ctx → 原样透传（向后兼容红线）', () => {
    const next = { lessons: ['L1', 'L2'] };
    expect(applyMonotonicGate(next)).toBe(next);
    expect(isMonotonicRejected(applyMonotonicGate(next))).toBe(false);
  });

  it('严格提升 + critical 不回归 → 采纳', () => {
    const r = applyMonotonicGate('next', ctx({ 'tool.success_rate': 0.7 }, { 'tool.success_rate': 0.85 }));
    expect(isMonotonicRejected(r)).toBe(false);
    expect((r as { value: string }).value).toBe('next');
  });

  it('critical 回归 → 拒绝并给回滚计划（fail-closed）', () => {
    const r = applyMonotonicGate('next', ctx({ 'tool.success_rate': 0.9 }, { 'tool.success_rate': 0.5 }));
    expect(isMonotonicRejected(r)).toBe(true);
    const rej = r as Extract<ReturnType<typeof applyMonotonicGate<string>>, { ok: false }>;
    expect(rej.reason).toMatch(/^CRITICAL_REGRESSION/);
    expect(rej.rollback.action).toBe('restore');
    expect(rej.rollback.targetVersion).toBe(3);
  });

  it('critical 空集 → 拒绝（空集 fail-open 防线）', () => {
    const r = applyMonotonicGate('next', ctx({ 'tool.success_rate': 0.7 }, { 'tool.success_rate': 0.9 }, new Set()));
    expect(isMonotonicRejected(r)).toBe(true);
    expect((r as { reason: string }).reason).toBe('CRITICAL_CRITERIA_EMPTY');
  });

  it('digest 可选：不传则不校验；evidenceDigest 与 currentDigest 不一致 → 拒绝（R5 可达性）', () => {
    const c = ctx({ 'tool.success_rate': 0.7 }, { 'tool.success_rate': 0.9 });
    const r = applyMonotonicGate('next', { ...c, evidenceDigest: undefined, currentDigest: undefined });
    expect(isMonotonicRejected(r)).toBe(false); // 可选，不传不校验
    // 传了就必须相等：构建时刻 digest ≠ 现行 digest → EVIDENCE_DIGEST_MISMATCH
    const r2 = applyMonotonicGate('next', { ...c, evidenceDigest: 'built-then', currentDigest: 'now' });
    expect(isMonotonicRejected(r2)).toBe(true);
    expect((r2 as { reason: string }).reason).toBe('EVIDENCE_DIGEST_MISMATCH');
    // 相等 → 放行
    const r3 = applyMonotonicGate('next', { ...c, evidenceDigest: 'same', currentDigest: 'same' });
    expect(isMonotonicRejected(r3)).toBe(false);
  });

  it('BASE_VERSION_DRIFT：候选 baseVersion 与 π 版本不一致 → 内核拒绝（乐观锁）', () => {
    const cand = buildCandidate(basePolicy.version, edits, 7, undefined);
    cand.baseVersion = 99; // 模拟构造后 π 版本前进（竞态漂移）
    const d = acceptCandidate(basePolicy, cand, { base: { 'tool.success_rate': 0.7 }, candidate: { 'tool.success_rate': 0.9 } }, new Set(['tool.success_rate']));
    expect(d.decision).toBe('reject');
    expect(d.reason).toBe('BASE_VERSION_DRIFT');
  });

  it('verdictsToScores：pass=1 / fail=0 / unexec 跳过', () => {
    const s = verdictsToScores([v('a', 'pass'), v('b', 'fail'), v('c', 'unexec'), v('d', 'pass', 0.4)]);
    expect(s).toEqual({ a: 1, b: 0, d: 0.4 });
  });

  it('buildHeldout：键集对齐，缺键补 0', () => {
    const h = buildHeldout([v('a', 'pass')], [v('b', 'fail')]);
    expect(h.base).toEqual({ a: 1, b: 0 });
    expect(h.candidate).toEqual({ a: 0, b: 0 });
  });
});

describe('A-13 接线 · 编排/资源装配层', () => {
  it('assertDAG：拓扑序 + 环检测（真实 DAG 展开链路）', () => {
    expect(assertDAG(['A', 'B', 'C'], [['A', 'B'], ['B', 'C']])).toEqual(['A', 'B', 'C']);
    expect(() => assertDAG(['A', 'B'], [['A', 'B'], ['B', 'A']])).toThrow(/Cycle/);
  });
  it('governancePort：默认治理端口可替换', () => {
    expect(typeof governancePort().narrowPermissions).toBe('function');
  });
  it('assembleResources：带预算裁剪 + 溯源 + dropped', () => {
    const bundle = assembleResources([
      { kind: 'skill', path: 's1', content: 'x'.repeat(100), tokens: 100, sourceId: 'src1' },
      { kind: 'skill', path: 's2', content: 'y'.repeat(100), tokens: 100, sourceId: 'src2' },
    ], 150);
    expect(bundle.totalTokens).toBe(100);
    expect(bundle.dropped.length).toBe(1);
    expect(bundle.provenance.get('src1')).toBe('s1');
  });
  it('retrieveMemory：按层隔离预算', () => {
    const store = new Map<MemoryTier, string[]>([
      ['procedural', Array(50).fill('步骤 通用 流程 重复')],
      ['semantic', ['用户 偏好 关键 事实']],
      ['episodic', []],
    ]);
    const budget: RetrievalBudget = { maxTokens: 4000, tierWeights: { procedural: 0.5, semantic: 0.3, episodic: 0.2 } };
    expect(retrieveMemory('关键 事实', store, budget).some((m) => m.includes('关键'))).toBe(true);
  });
});

describe('R6 createMonotonicApplyHook 真实注入语义', () => {
  const run = { verdicts: [v('tool.success_rate', 'fail')], sessionId: 's', runId: 3 } as never;
  it('observe 模式：不拦截，增量非空时透传 applyFromJudge', () => {
    const calls: string[] = [];
    let applied = 0;
    const hook = createMonotonicApplyHook<{ ok: true }>({
      getCurrentPolicy: () => ({ version: 1, thresholds: {}, lessons: [] }),
      lessonsFor: () => ['L-x'],
      applyFromJudge: () => { applied++; return { ok: true } as never; },
      mode: 'observe',
      onDecision: (info) => calls.push(info.outcome),
    });
    expect(hook({ applyFromJudge: () => null }, run as never, 3)).toEqual({ ok: true });
    expect(applied).toBe(1);
    expect(calls).toEqual(['observe-apply']);
  });

  it('observe 模式：无失败经验 → skip，不调用 applyFromJudge', () => {
    let applied = 0;
    const hook = createMonotonicApplyHook({
      getCurrentPolicy: () => ({ version: 1, thresholds: {}, lessons: [] }),
      lessonsFor: () => [],
      applyFromJudge: () => { applied++; return null; },
      mode: 'observe',
    });
    expect(hook({ applyFromJudge: () => null }, run as never, 3)).toBeNull();
    expect(applied).toBe(0);
  });

  it('enforce（B1）：历史基线显示关键判据回归 → 投毒隔离，不落盘', async () => {
    const { historyScores, detectCriticalRegression } = await import('../src/services/governance/monotonic-gate.js');
    let applied = 0;
    const reasons: string[] = [];
    const hook = createMonotonicApplyHook({
      getCurrentPolicy: () => ({ version: 1, thresholds: {}, lessons: [] }),
      lessonsFor: () => ['L-x'],
      applyFromJudge: () => { applied++; return { ok: true }; },
      mode: 'enforce',
      historyVerdicts: () => [[v('tool.success_rate', 'pass')]], // 历史均分 1.0
      criticalCriteria: new Set(['tool.success_rate']),
      onDecision: (info) => reasons.push(info.reason),
    });
    // 本次 tool.success_rate=fail（0 < 1）→ 回归 → 隔离
    expect(hook({ applyFromJudge: () => null }, run as never, 3)).toBeNull();
    expect(applied).toBe(0);
    expect(reasons[0]).toBe('CRITICAL_REGRESSION_VS_HISTORY:tool.success_rate');
    // 基线折算与回归检测各自可独立验证
    expect(historyScores([[v('tool.success_rate', 'pass')], [v('tool.success_rate', 'fail')]])).toEqual({ 'tool.success_rate': 0.5 });
    expect(detectCriticalRegression({ 'tool.success_rate': 0.4 }, { 'tool.success_rate': 0.5 }, new Set(['tool.success_rate']))).toEqual(['tool.success_rate']);
    expect(detectCriticalRegression({ 'tool.success_rate': 0.6 }, { 'tool.success_rate': 0.5 }, new Set(['tool.success_rate']))).toEqual([]);
  });

  it('enforce（B1）：无历史基线（冷启动）或无回归 → 正常采纳', () => {
    let applied = 0;
    const hook = createMonotonicApplyHook({
      getCurrentPolicy: () => ({ version: 1, thresholds: {}, lessons: ['L0'] }),
      lessonsFor: () => ['L-x'],
      applyFromJudge: () => { applied++; return { ok: true }; },
      mode: 'enforce',
      historyVerdicts: () => [], // 冷启动无基线
      criticalCriteria: new Set(['tool.success_rate']),
    });
    const run2 = { verdicts: [v('tool.success_rate', 'pass')], sessionId: 's', runId: 4 } as never;
    expect(hook({ applyFromJudge: () => null }, run2 as never, 4)).toEqual({ ok: true });
    expect(applied).toBe(1);
  });
});

describe('R17 running 集维护（防双活跃）', () => {
  it('resume 登记、interrupt 释放（此前只有 delete 无 add）', async () => {
    const { resumeThread, interruptThread, startThread } = await import('../src/services/governance/orchestration.js');
    const state = {
      active: new Map(), turns: new Map(), running: new Set<string>(),
      memory: new Map(), policy: { maxThreads: 8, maxTurnsPerThread: 32, allowFork: true, allowSteer: true, memoryBudgetTokens: 8000 },
    } as never as Parameters<typeof startThread>[0];
    startThread(state, { id: 't1', createdAt: 0, updatedAt: 0, metadata: {} } as never);
    resumeThread(state, 't1', 'react', {});
    expect((state as unknown as { running: Set<string> }).running.has('t1')).toBe(true);
    interruptThread(state, 't1');
    expect((state as unknown as { running: Set<string> }).running.has('t1')).toBe(false);
  });
});

describe('B2 技能注入走 resource-memory 预算装配', () => {
  it('skillResourceDescriptors：token 估算 + sourceId=技能名', async () => {
    const { skillResourceDescriptors } = await import('../src/services/governance/orchestration-gate.js');
    const ds = skillResourceDescriptors([{ name: 's1', description: 'd', steps: ['a', 'b'] }]);
    expect(ds[0]!.kind).toBe('skill');
    expect(ds[0]!.sourceId).toBe('s1');
    expect(ds[0]!.path).toBe('skill:s1');
    expect(ds[0]!.tokens).toBeGreaterThan(0);
    expect(ds[0]!.content).toContain('1. a');
  });

  it('预算装配：超额技能进 dropped（显式记录），命中的可被渲染集保留', async () => {
    const { skillResourceDescriptors, assembleResources } = await import('../src/services/governance/orchestration-gate.js');
    const skills = [
      { name: 'big', description: 'x'.repeat(4000), steps: [] as string[] },
      { name: 'small', description: 'y', steps: [] as string[] },
    ];
    const bundle = assembleResources(skillResourceDescriptors(skills), 200);
    expect(bundle.dropped.length).toBeGreaterThanOrEqual(1);
    expect(bundle.skills.length + bundle.dropped.length).toBe(2);
  });
});
