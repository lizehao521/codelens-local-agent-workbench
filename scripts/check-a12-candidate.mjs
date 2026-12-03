#!/usr/bin/env node
/**
 * A-12 候选纯函数自测（不改 src/、不改 tests/、不 promote 到 CI）。
 *
 * 覆盖 acceptCandidate 的 fail-closed 口径：版本漂移、digest 不一致、NO_OP、
 * critical 空集、heldout 缺键、critical 回归、非严格提升；以及 buildCandidate /
 * rollbackPlan 的无副作用契约。
 *
 * 用法：npx tsx scripts/check-a12-candidate.mjs
 */

import {
  acceptCandidate,
  buildCandidate,
  rollbackPlan,
} from '../server/candidates/a121-monotonic-accept.candidate.ts';

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const base = { version: 1, thresholds: {}, lessons: [] };
const edits = { addedLessons: ['lesson-a'], thresholdDeltas: {} };
const candidate = { id: 'cand-a', baseVersion: 1, edits, judgeRunId: 7, createdAt: 1 };
const critical = new Set(['a']);

const cases = [];

const accept = acceptCandidate(base, candidate, { base: { a: 0.5, b: 0.5 }, candidate: { a: 0.6, b: 0.5 } }, critical);
assert(accept.decision === 'accept' && accept.reason === 'MONOTONIC_IMPROVEMENT', 'strict improvement should accept');
cases.push('accept-strict-improvement');

assert(acceptCandidate(base, { ...candidate, baseVersion: 2 }, { base: { a: 0.5 }, candidate: { a: 0.6 } }, critical).reason === 'BASE_VERSION_DRIFT', 'base drift');
cases.push('reject-base-version-drift');

assert(
  acceptCandidate(base, { ...candidate, evidenceDigest: 'bad' }, { base: { a: 0.5 }, candidate: { a: 0.6 } }, critical, 'good').reason === 'EVIDENCE_DIGEST_MISMATCH',
  'digest mismatch',
);
cases.push('reject-digest-mismatch');

assert(
  acceptCandidate(base, { ...candidate, edits: { addedLessons: [], removedLessons: [], thresholdDeltas: {} } }, { base: { a: 0.5 }, candidate: { a: 0.6 } }, critical).reason === 'NO_OP',
  'no-op',
);
cases.push('reject-no-op');

assert(
  acceptCandidate(base, candidate, { base: { a: 0.5 }, candidate: { a: 0.6 } }, new Set()).reason === 'CRITICAL_CRITERIA_EMPTY',
  'empty critical',
);
cases.push('reject-empty-critical');

assert(
  acceptCandidate(base, candidate, { base: { a: 0.5 }, candidate: { a: 0.6 } }, new Set(['missing'])).reason.startsWith('CRITICAL_CRITERIA_NOT_IN_HELDOUT'),
  'critical missing from heldout',
);
cases.push('reject-critical-not-in-heldout');

const regression = acceptCandidate(
  base,
  candidate,
  { base: { a: 0.5, b: 0.5 }, candidate: { a: 0.4, b: 0.9 } },
  critical,
);
assert(regression.decision === 'reject' && regression.reason.startsWith('CRITICAL_REGRESSION'), 'critical regression');
cases.push('reject-critical-regression');

assert(
  acceptCandidate(base, candidate, { base: { a: 0.5 }, candidate: { a: 0.5 } }, critical).reason === 'NO_STRICT_IMPROVEMENT',
  'no strict improvement',
);
cases.push('reject-no-strict-improvement');

assert(
  acceptCandidate(base, candidate, { base: { a: 0.5 }, candidate: { a: 0.55 } }, critical).decision === 'accept',
  'small strict improvement should accept',
);
cases.push('accept-small-improvement');

const built = buildCandidate(1, edits, 7);
assert(built.baseVersion === 1 && built.judgeRunId === 7 && built.edits.addedLessons[0] === 'lesson-a', 'buildCandidate contract');
const plan = rollbackPlan(candidate, 'test');
assert(plan.action === 'restore' && plan.targetVersion === 1 && plan.candidateId === 'cand-a', 'rollbackPlan contract');
cases.push('build-and-rollback-contract');

console.log(`A12_SELFTEST ${cases.length}/${cases.length} PASS`);
console.log(cases.join('\n'));