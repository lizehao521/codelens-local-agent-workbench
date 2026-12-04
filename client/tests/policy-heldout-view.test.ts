// P3：π′ 细判观测面展示语义 + 契约透传。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { heldoutPresentation, formatScoreDelta } from '../src/lib/policy-heldout';
import { getPolicyVersions } from '../src/services/api-policy';

afterEach(() => vi.unstubAllGlobals());

describe('P3 细判展示语义', () => {
  it('三态标签与着色：accept/reject/undecidable', () => {
    expect(heldoutPresentation('accept').label).toContain('通过');
    expect(heldoutPresentation('reject').label).toContain('回滚');
    expect(heldoutPresentation('undecidable').label).toContain('待定');
    expect(heldoutPresentation('reject').className).toContain('danger');
  });

  it('分差格式化：正号/负号/缺省', () => {
    expect(formatScoreDelta(0.5)).toBe('+0.50');
    expect(formatScoreDelta(-0.25)).toBe('-0.25');
    expect(formatScoreDelta(null)).toBe('—');
    expect(formatScoreDelta(Number.NaN)).toBe('—');
  });
});

describe('P3 heldout 契约透传', () => {
  it('versions 响应携带 heldout 字段原样透传', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      versions: [{
        version: 3, parentVersion: 2, sourceJudgment: 'judge:run:7:x', createdAt: 1,
        current: true, lessonCount: 1,
        diff: { added: [], removed: [], thresholdChanges: [] },
        heldout: { verdict: 'reject', reason: 'CRITICAL_REGRESSION:tool.success_rate', scoreDelta: -0.5 },
      }],
      currentVersion: 3, total: 1,
    }), { status: 200 })));
    const out = await getPolicyVersions();
    expect(out.versions[0]?.heldout?.verdict).toBe('reject');
    expect(out.versions[0]?.heldout?.scoreDelta).toBe(-0.5);
    expect(out.versions[0]?.heldout?.reason).toContain('tool.success_rate');
  });
});
