// D10：π 版本契约复核 —— C3 两阶段对账的回滚可经 source_judgment 溯源，
// 前端既有 PolicyVersionsModal 已消费本契约（历史只读 + 追加式回滚）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPolicyVersions, rollbackPolicy, isRollbackJudgment } from '../src/services/api-policy';

afterEach(() => vi.unstubAllGlobals());

describe('D10 policy 版本契约', () => {
  it('版本链走 /api/v1/policy/versions?limit=…，source_judgment 可溯源 judge:run', async () => {
    const fetchSpy = vi.fn(async () => new Response(
      JSON.stringify({
        versions: [{
          version: 3, parentVersion: 2, sourceJudgment: 'judge:run:7:tool.success_rate',
          createdAt: 1, current: true, lessonCount: 2,
          diff: { added: [], removed: [], thresholdChanges: [] },
        }],
        currentVersion: 3, total: 1,
      }),
      { status: 200 },
    ));
    vi.stubGlobal('fetch', fetchSpy);
    const out = await getPolicyVersions();
    expect(out.versions[0]?.sourceJudgment).toContain('judge:run:7');
    expect(fetchSpy).toHaveBeenCalledWith('/api/v1/policy/versions?limit=20', { signal: expect.anything() });
  });

  it('回滚是追加式写操作（POST /policy/rollback）', async () => {
    const fetchSpy = vi.fn(async () => new Response(
      JSON.stringify({ rolledBackTo: 2, currentVersion: 4 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const out = await rollbackPolicy(2);
    expect(out.currentVersion).toBe(4);
    const calls = fetchSpy.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(String(calls[0]?.[0])).toContain('/policy/rollback');
    expect(String(calls[0]?.[1]?.body)).toContain('"version":2');
  });
});

describe('E3 回滚来源判定', () => {
  it('rollback: 前缀判回滚；judge:run/空判非回滚', () => {
    expect(isRollbackJudgment('rollback:from-v4-to-v2')).toBe(true);
    expect(isRollbackJudgment('judge:run:7:tool.success_rate')).toBe(false);
    expect(isRollbackJudgment(null)).toBe(false);
    expect(isRollbackJudgment(undefined)).toBe(false);
  });
});
