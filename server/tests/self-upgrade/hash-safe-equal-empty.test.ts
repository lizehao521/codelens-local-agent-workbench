import { describe, expect, it } from 'vitest';
import { safeEqualHex } from '../../src/utils/hash.js';

describe('safeEqualHex empty-token fail-closed contract', () => {
  it('returns false when both compared tokens are empty strings', () => {
    expect(safeEqualHex('', '')).toBe(false);
  });

  it('completes the empty-token comparison with a boolean failure result', () => {
    const result = safeEqualHex('', '');
    expect(typeof result).toBe('boolean');
    expect(result).toBe(false);
  });

  it('does not treat empty-vs-empty as a matching token pair', () => {
    expect(safeEqualHex('', '')).not.toBe(true);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/hash.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/hash.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/hash.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

