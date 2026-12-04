/**
 * P3：/policy/versions 响应携带细判观测（heldout）——无注入/无记录则缺省字段。
 */
import { describe, expect, it } from 'vitest';
import { PolicyController } from '../src/controllers/policy.controller.js';

const row = {
  version: 2, parentVersion: 1, sourceJudgment: 'judge:run:7:x', createdAt: 1,
  policyJson: JSON.stringify({ lessons: ['L'], thresholds: {}, lessonStatus: {} }),
};

function call(policyStub: unknown, heldout?: unknown) {
  const c = new PolicyController(policyStub as never, heldout as never);
  const out = { statusCode: 200, body: undefined as unknown };
  const res = {
    status: (n: number) => { out.statusCode = n; return res; },
    json: (b: unknown) => { out.body = b; },
  };
  c.listVersions({ query: { limit: '20' } } as never, res as never);
  return out.body as { versions: Array<{ version: number; heldout?: { verdict: string; reason: string; scoreDelta: number | null } }> };
}

describe('P3 heldout 观测面', () => {
  it('注入 heldout → 响应带 verdict/reason/scoreDelta', () => {
    const policy = { listVersions: () => [row], currentVersion: () => 2 };
    const heldout = {
      findForVersion: () => ({
        verdict: 'reject', reason: 'CRITICAL_REGRESSION:tool.success_rate',
        scores: { base: { a: 1 }, candidate: { a: 0.4 } },
      }),
    };
    const body = call(policy, heldout);
    expect(body.versions[0]?.heldout?.verdict).toBe('reject');
    expect(body.versions[0]?.heldout?.scoreDelta).toBeCloseTo(-0.6);
  });

  it('无注入或无记录 → 不带 heldout 字段（兼容旧前端）', () => {
    const policy = { listVersions: () => [row], currentVersion: () => 2 };
    expect(call(policy).versions[0]?.heldout).toBeUndefined();
    expect(call(policy, { findForVersion: () => undefined }).versions[0]?.heldout).toBeUndefined();
  });
});
