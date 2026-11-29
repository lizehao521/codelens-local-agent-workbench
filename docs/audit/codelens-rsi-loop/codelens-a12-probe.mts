import { acceptCandidate, buildCandidate, rollbackPlan, type HeldoutScores, type CandidatePolicy, type AcceptDecision } from './codelens-local-agent-workbench/server/candidates/a121-monotonic-accept.candidate.ts';

const P = '/workspace/codelens-local-agent-workbench/server/candidates/a121-monotonic-accept.candidate.ts';
console.log('probe module:', P);

let pass = 0;
let fail = 0;
const ck = (n: string, c: boolean) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n); } };

const KEY = new Set(['tool.success_rate', 'task.terminal', 'loop.health']);
const base = { version: 1, thresholds: {}, lessons: [] };
const cand = (v = 1, edits: any = { addedLessons: ['L2'], thresholdDeltas: {} }, digest?: string): CandidatePolicy => ({
  id: 'c1', baseVersion: v, edits, judgeRunId: 1, ...(digest ? { evidenceDigest: digest } : {}), createdAt: 1,
});
const ho = (b: Record<string, number>, c: Record<string, number>): HeldoutScores => ({ base: b, candidate: c });
const goodB = { 'tool.success_rate': 0.72, 'task.terminal': 0.68, 'loop.health': 0.80, 'approval.friction': 0.90 };
const rising = { 'tool.success_rate': 0.75, 'task.terminal': 0.71, 'loop.health': 0.83, 'approval.friction': 0.90 };

// ===== 正常路径（应 accept）=====
let r: AcceptDecision = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, rising), KEY, 'd');
ck('N1 全提升+critical无回归+digest一致 → accept', r.decision === 'accept' && r.reason === 'MONOTONIC_IMPROVEMENT');

// ===== DUEL-A-1：critical 空集 fail-open（A 攻 B 的 P0）=====
r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, rising), new Set(), 'd');
ck('DUEL-A-1 critical空集 → reject', r.decision === 'reject' && r.reason === 'CRITICAL_CRITERIA_EMPTY');

// ===== DUEL-A-2：critical 声明但 heldout 缺键静默跳过（A 攻 B 的 P1）=====
const k2 = new Set(['tool.success_rate', 'plan.admission']); // plan.admission 不在 heldout
r = acceptCandidate(base, cand(1, undefined, 'd'), ho({ 'tool.success_rate': 0.5 }, { 'tool.success_rate': 0.9 }), k2, 'd');
ck('DUEL-A-2 critical缺键 → reject', r.decision === 'reject' && r.reason.startsWith('CRITICAL_CRITERIA_NOT_IN_HELDOUT'));

// ===== DUEL-A-4 / DUEL-B-3：baseVersion 漂移（双方共识 P0/P2）=====
r = acceptCandidate(base, cand(999, undefined, 'd'), ho(goodB, rising), KEY, 'd');
ck('DUEL-B-3 baseVersion漂移 → reject', r.decision === 'reject' && r.reason === 'BASE_VERSION_DRIFT');

// ===== DUEL-B-1：关键判据缺失静默跳过（B 攻 A 的 P0）=====
r = acceptCandidate(base, cand(1, undefined, 'd'), ho({ 'unrelated.metric': 0.95 }, { 'unrelated.metric': 0.96 }), KEY, 'd');
ck('DUEL-B-1 关键判据缺失 → reject', r.decision === 'reject' && r.reason.startsWith('CRITICAL_CRITERIA_NOT_IN_HELDOUT'));

// ===== DUEL-B-2：digest 篡改（B 攻 A 的 P0）=====
r = acceptCandidate(base, cand(1, undefined, 'tampered'), ho(goodB, rising), KEY, 'real-digest');
ck('DUEL-B-2 digest不匹配 → reject', r.decision === 'reject' && r.reason === 'EVIDENCE_DIGEST_MISMATCH');

// ===== DUEL-B-4：NO_OP（B 攻 A 的 P1）=====
r = acceptCandidate(base, cand(1, { addedLessons: [], thresholdDeltas: {} }, 'd'), ho(goodB, rising), KEY, 'd');
ck('DUEL-B-4 NO_OP → reject', r.decision === 'reject' && r.reason === 'NO_OP');

// ===== critical 回归（双方确认的正确防线）=====
r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, { ...rising, 'tool.success_rate': 0.70 }), KEY, 'd');
ck('critical回归 → reject 并列出', r.decision === 'reject' && r.reason.startsWith('CRITICAL_REGRESSION') && r.criticalRegressions.includes('tool.success_rate'));

// ===== 键集不一致 / 空集 / 越界（双方 no_bug 确认）=====
r = acceptCandidate(base, cand(1, undefined, 'd'), ho({ 'tool.success_rate': 0.72 }, rising), KEY, 'd');
ck('键集不一致 → reject', r.decision === 'reject' && r.reason === 'HELDOUT_KEY_SET_MISMATCH');
r = acceptCandidate(base, cand(1, undefined, 'd'), ho({}, {}), KEY, 'd');
ck('heldout空 → reject', r.decision === 'reject' && r.reason === 'HELDOUT_EMPTY');
r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, { ...goodB, 'tool.success_rate': 1.5 }), KEY, 'd');
ck('分数越界 → reject', r.decision === 'reject' && r.reason.startsWith('HELDOUT_SCORE_OUT_OF_RANGE'));
r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, { ...goodB, 'tool.success_rate': NaN }), KEY, 'd');
ck('NaN → reject', r.decision === 'reject' && r.reason.startsWith('HELDOUT_INVALID_SCORE'));

// ===== 总分未严格提升 =====
r = acceptCandidate(base, cand(1, undefined, 'd'), ho(goodB, { ...goodB }), KEY, 'd');
ck('总分持平 → reject', r.decision === 'reject' && r.reason === 'NO_STRICT_IMPROVEMENT');

// ===== rollback 恒指 baseVersion（DUEL-B-8 回应）=====
const rp = rollbackPlan(cand(1), 'test');
ck('rollback → target=baseVersion', rp.action === 'restore' && rp.targetVersion === 1 && rp.candidateId === 'c1');

console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
process.exit(fail ? 1 : 0);
