/**
 * D-52 接线写真探针：验证 a121/a13 接入真实调用点。
 *  - 静态追调用方：agent-loop 第194行 deps 字段 + 第1402行 gate 三元接线存在；
 *    task-decomposer topoOrder 委托 assertDAG。
 *  - 动态：gate 拒绝分支返回 rollback、兼容分支原样、DAG 边方向/环检测。
 */
import { readFileSync } from 'node:fs';
import {
  applyMonotonicGate, isMonotonicRejected, verdictsToScores, buildHeldout,
  type MonotonicGateContext,
} from '/workspace/codelens-local-agent-workbench/server/src/services/governance/monotonic-gate.ts';
import { assertDAG } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/orchestration-gate.ts';
import type { CriterionVerdict } from '/workspace/codelens-local-agent-workbench/server/src/services/judge/types.ts';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const R = '/workspace/codelens-local-agent-workbench/server/src';

const loop = readFileSync(`${R}/services/agent/agent-loop.service.ts`, 'utf8');
const decomp = readFileSync(`${R}/services/plan/task-decomposer.ts`, 'utf8');

// ── 静态追调用方 ───────────────────────────────────────────────────────────
ok('[接线] agent-loop deps 暴露 monotonicGate 可选 hook', /monotonicGate\?:.*MonotonicApplyHook/.test(loop));
ok('[接线] agent-loop judge 收尾调用 gate（有 hook 走 hook，无 hook 原样）',
  /this\.deps\.monotonicGate\s*\?\s*\(this\.deps\.monotonicGate\(policy, run, run\.runId \?\? 0\)/.test(loop));
ok('[接线] task-decomposer topoOrder 委托 assertDAG', /return assertDAG\(nodes, edges\)/.test(decomp));
ok('[接线] DAG 边方向 [dep,k]', /edges\.push\(\[dep, k\]\)/.test(decomp));

// ── 动态写真 ───────────────────────────────────────────────────────────────
const basePolicy = { version: 5, thresholds: { minToolSuccessRate: 0.6 }, lessons: ['L1'] };
const edits = { addedLessons: ['L2'], thresholdDeltas: {} };
const ctx = (base: Record<string, number>, cand: Record<string, number>, critical = new Set(['tool.success_rate']), digest?: string): MonotonicGateContext => ({
  basePolicy, edits, judgeRunId: 11, heldout: { base, candidate: cand }, criticalCriteria: critical,
  ...(digest ? { currentDigest: digest } : {}),
});

const compat = applyMonotonicGate('SENTINEL');
ok('[兼容] 无 ctx 原样透传（同一引用）', compat === 'SENTINEL');
ok('[兼容] isMonotonicRejected(compat)=false', !isMonotonicRejected(compat));

const rej = applyMonotonicGate('NEXT', ctx({ 'tool.success_rate': 0.92 }, { 'tool.success_rate': 0.4 }));
ok('[拒绝] critical 回归 → ok=false', isMonotonicRejected(rej));
if (isMonotonicRejected(rej)) {
  ok('[拒绝] reason 为 CRITICAL_REGRESSION', rej.reason.startsWith('CRITICAL_REGRESSION'));
  ok('[拒绝] rollback 指向 baseVersion=5', rej.rollback.targetVersion === 5 && rej.rollback.action === 'restore');
}

const acc = applyMonotonicGate('NEXT', ctx({ 'tool.success_rate': 0.7 }, { 'tool.success_rate': 0.86 }));
ok('[采纳] 严格提升 → 返回 value=NEXT', !isMonotonicRejected(acc) && (acc as { value: string }).value === 'NEXT');

const v = (criterion: string, status: 'pass' | 'fail' | 'unexec', score?: number): CriterionVerdict =>
  ({ layer: 'L1', criterion, status, ...(score !== undefined ? { score } : {}) });
ok('[评分] unexec 跳过', JSON.stringify(verdictsToScores([v('a', 'pass'), v('b', 'unexec')])) === JSON.stringify({ a: 1 }));
ok('[评分] score 越界 clip 到 [0,1]', verdictsToScores([v('a', 'pass', 1.7)])['a'] === 1);
const h = buildHeldout([v('a', 'pass')], [v('b', 'fail')]);
ok('[留出] 键集对齐缺键补 0', h.base['b'] === 0 && h.candidate['a'] === 0);
ok('[DAG] 拓扑序', JSON.stringify(assertDAG(['A', 'B', 'C'], [['A', 'B'], ['B', 'C']])) === JSON.stringify(['A', 'B', 'C']));
ok('[DAG] 环检测', (() => { try { assertDAG(['A', 'B'], [['A', 'B'], ['B', 'A']]); return false; } catch { return true; } })());
ok('[DAG] 重复边去重不改结果', JSON.stringify(assertDAG(['A', 'B'], [['A', 'B'], ['A', 'B']])) === JSON.stringify(['A', 'B']));

console.log(`\nWIRING VERDICT: ${pass} PASS / ${fail} FAIL`);
