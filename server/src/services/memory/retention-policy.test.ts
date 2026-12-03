/**
 * C1 声明：Memory 维——保留预算与冲突消解策略的自证判据。
 */
import { describe, expect, it } from 'vitest';
import { resolveConflict, selectRetained, type MemoryRecord } from './retention-policy.js';

const rec = (id: string, overrides: Partial<MemoryRecord> = {}): MemoryRecord => ({
  id,
  tier: 'semantic',
  content: `content-${id}`,
  tokens: 10,
  createdAt: 1,
  trust: 0.8,
  ...overrides,
});

describe('retention-policy · selectRetained', () => {
  it('预算内全保留', () => {
    const plan = selectRetained([rec('a'), rec('b')], { maxTokens: 30, minTrust: 0.5 });
    expect(plan.kept.map((r) => r.id)).toEqual(['a', 'b']);
    expect(plan.evicted).toHaveLength(0);
    expect(plan.keptTokens).toBe(20);
  });

  it('超预算时按信任淘汰', () => {
    const plan = selectRetained(
      [rec('low', { trust: 0.6 }), rec('high', { trust: 0.9 })],
      { maxTokens: 10, minTrust: 0.5 },
    );
    expect(plan.kept.map((r) => r.id)).toEqual(['high']);
    expect(plan.evicted.map((r) => r.id)).toEqual(['low']);
  });

  it('pinned 优先保留', () => {
    const plan = selectRetained(
      [rec('pinned', { pinned: true, trust: 0.5 }), rec('normal', { trust: 0.99 })],
      { maxTokens: 10, minTrust: 0.4 },
    );
    expect(plan.kept[0]!.id).toBe('pinned');
  });

  it('低信任记录显式淘汰（不静默丢弃）', () => {
    const plan = selectRetained([rec('bad', { trust: 0.1 })], { maxTokens: 100, minTrust: 0.5 });
    expect(plan.kept).toHaveLength(0);
    expect(plan.evicted.map((r) => r.id)).toEqual(['bad']);
  });

  it('单条超预算直接淘汰', () => {
    const plan = selectRetained([rec('huge', { tokens: 100 })], { maxTokens: 10, minTrust: 0.5 });
    expect(plan.kept).toHaveLength(0);
    expect(plan.evicted.map((r) => r.id)).toEqual(['huge']);
  });

  it('非法预算 fail-closed：只保留 pinned', () => {
    const plan = selectRetained(
      [rec('a'), rec('pinned', { pinned: true })],
      { maxTokens: 0, minTrust: 0.5 },
    );
    expect(plan.kept.map((r) => r.id)).toEqual(['pinned']);
  });
});

describe('retention-policy · resolveConflict', () => {
  it('内容相同 → keep-existing', () => {
    const d = resolveConflict(rec('a', { content: 'x' }), rec('b', { content: 'x' }));
    expect(d.resolution).toBe('keep-existing');
  });

  it('新记忆信任显著更高 → replace', () => {
    const d = resolveConflict(rec('old', { trust: 0.5 }), rec('new', { trust: 0.9 }));
    expect(d.resolution).toBe('replace');
    expect(d.winner?.id).toBe('new');
  });

  it('同层且信任接近 → merge', () => {
    const d = resolveConflict(rec('old', { trust: 0.8 }), rec('new', { trust: 0.85 }));
    expect(d.resolution).toBe('merge');
    expect(d.winner?.content).toContain('content-old');
    expect(d.winner?.content).toContain('content-new');
  });

  it('新记忆未显著优于旧记忆 → keep-existing（fail-closed）', () => {
    const d = resolveConflict(rec('old', { trust: 0.9 }), rec('new', { trust: 0.6 }));
    expect(d.resolution).toBe('keep-existing');
  });
});