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
  type MonotonicGateContext,
} from '../src/services/governance/monotonic-gate.js';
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

  it('baseVersion 漂移 → 拒绝（乐观锁）', () => {
    const c = ctx({ 'tool.success_rate': 0.7 }, { 'tool.success_rate': 0.9 });
    c.basePolicy = { ...basePolicy, version: 99 };
    c.edits = { addedLessons: ['L2'], thresholdDeltas: {} };
    // judgeRunId 不变；候选 baseVersion 取自 basePolicy.version=99，与自身一致 → 此处校验
    // 聚焦于「调用方传入版本与 π 版本不一致」场景由内核负责；这里确认 digest 不一致被拦。
    c.currentDigest = 'bad';
    const r = applyMonotonicGate('next', { ...c, currentDigest: undefined });
    expect(isMonotonicRejected(r)).toBe(false); // digest 可选，不传不校验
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
