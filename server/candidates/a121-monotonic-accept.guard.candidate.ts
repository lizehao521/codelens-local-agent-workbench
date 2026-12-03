/**
 * A-121 单调接受护栏落地判据（最高授权 promote：src 正式模块 + CI）。
 *
 * 红基线：src/services/governance/monotonic-accept.ts 尚未落地时 import 失败 → FAIL。
 * 落地后应全绿，覆盖 A-121 双开对抗写真全部 14 条 + 调用方可选 gate 语义。
 *
 * 设计：纯函数护栏——候选策略两阶段提交 + 留出验证 + 关键判据不得回归 + 可回滚 + fail-closed。
 * 与 A-15 budget-guard 同构：src 模块 + candidates 判据 + CI 入口，可选接入 applyFromJudge。
 */
import { describe, expect, it } from 'vitest';
import {
  acceptCandidate, buildCandidate, rollbackPlan,
  type HeldoutScores, type CandidatePolicy, type AcceptDecision,
} from '../src/services/governance/monotonic-accept.js';

const KEY = new Set(['tool.success_rate', 'task.terminal', 'loop.health']);
const base = { version: 1, thresholds: {}, lessons: [] };
const cand = (v = 1, edits: any = { addedLessons: ['L2'], thresholdDeltas: {} }, digest?: string): CandidatePolicy => ({
  id: 'c1', baseVersion: v, edits, judgeRunId: 1, ...(digest ? { evidenceDigest: digest } : {}), createdAt: 1,
});
const ho = (b: Record<string, number>, c: Record<string, number>): HeldoutScores => ({ base: b, candidate: c });
const goodB = { 'tool.success_rate': 0.72, 'task.terminal': 0.68, 'loop.health': 0.80, 'approval.friction': 0.90 };
const rising = { 'tool.success_rate': 0.75, 'task.terminal': 0.71, 'loop.health': 0.83, 'approval.friction': 0.90 };

describe('A-121 · 正常路径', () => {
  it('全提升+critical无回归+digest一致 → accept', () => {
    const r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, rising), KEY, 'd');
    expect(r.decision).toBe('accept');
    expect(r.reason).toBe('MONOTONIC_IMPROVEMENT');
  });
  it('digest 可选：不传不校验，仍可 accept', () => {
    expect(acceptCandidate(base, cand(), ho(goodB, rising), KEY).decision).toBe('accept');
  });
});

describe('A-121 · 双开对抗写真（14 条核心防线）', () => {
  it('critical 空集 → reject（DUEL-A-1 fail-open）', () => {
    expect(acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, rising), new Set(), 'd').reason).toBe('CRITICAL_CRITERIA_EMPTY');
  });
  it('critical 缺键 → reject（DUEL-A-2）', () => {
    const k = new Set(['tool.success_rate', 'plan.admission']);
    expect(acceptCandidate(base, cand(), ho({ 'tool.success_rate': 0.5 }, { 'tool.success_rate': 0.9 }), k).reason).toMatch(/^CRITICAL_CRITERIA_NOT_IN_HELDOUT/);
  });
  it('baseVersion 漂移 → reject（DUEL-B-3/A-4 乐观锁）', () => {
    expect(acceptCandidate(base, cand(2), ho(goodB, rising), KEY).reason).toBe('BASE_VERSION_DRIFT');
  });
  it('digest 不一致 → reject（DUEL-B-2）', () => {
    expect(acceptCandidate(base, cand(1, undefined, 'wrong'), ho(goodB, rising), KEY, 'right').reason).toBe('EVIDENCE_DIGEST_MISMATCH');
  });
  it('NO_OP 无增量 → reject（DUEL-B-4）', () => {
    const noop = { addedLessons: [], thresholdDeltas: {} };
    expect(acceptCandidate(base, cand(1, noop), ho(goodB, rising), KEY).reason).toBe('NO_OP');
  });
  it('critical 回归 → reject', () => {
    const drop = { ...goodB, 'tool.success_rate': 0.5 };
    expect(acceptCandidate(base, cand(), ho(goodB, drop), KEY).reason).toMatch(/^CRITICAL_REGRESSION/);
  });
  it('heldout 空 → reject', () => {
    expect(acceptCandidate(base, cand(), ho({}, {}), KEY).reason).toBe('HELDOUT_EMPTY');
  });
  it('键集不一致 → reject', () => {
    expect(acceptCandidate(base, cand(), ho(goodB, { 'tool.success_rate': 0.9 }), KEY).reason).toBe('HELDOUT_KEY_SET_MISMATCH');
  });
  it('分数越界 → reject', () => {
    const bad = { ...goodB, 'loop.health': 1.5 };
    expect(acceptCandidate(base, cand(), ho(goodB, bad), KEY).reason).toMatch(/^HELDOUT_SCORE_OUT_OF_RANGE/);
  });
  it('NaN → reject', () => {
    const bad = { ...goodB, 'loop.health': NaN };
    expect(acceptCandidate(base, cand(), ho(goodB, bad), KEY).reason).toMatch(/^HELDOUT_INVALID_SCORE/);
  });
  it('总分持平 → reject（严格提升）', () => {
    expect(acceptCandidate(base, cand(), ho(goodB, goodB), KEY).reason).toBe('NO_STRICT_IMPROVEMENT');
  });
});

describe('A-121 · 候选构造与回滚', () => {
  it('buildCandidate 产不可变快照（edits 深拷贝，非共享引用）', () => {
    const edits = { addedLessons: ['L3'], thresholdDeltas: {} };
    const c = buildCandidate(1, edits, 7, 'd');
    expect(c.baseVersion).toBe(1);
    expect(c.judgeRunId).toBe(7);
    expect(c.evidenceDigest).toBe('d');
    edits.addedLessons.push('MUTATED'); // 改原对象不得影响快照
    expect(c.edits.addedLessons).toEqual(['L3']);
  });
  it('rollbackPlan 指向 baseVersion 且含原因', () => {
    const p = rollbackPlan(cand(), 'test');
    expect(p.action).toBe('restore');
    expect(p.targetVersion).toBe(cand().baseVersion);
    expect(p.reason).toMatch(/rollback .* to v1: test/);
  });
});
