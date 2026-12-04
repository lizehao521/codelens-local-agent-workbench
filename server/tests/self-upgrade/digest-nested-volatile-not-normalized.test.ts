import { describe, expect, it } from 'vitest';
import { argsDigest, canonicalizeArgs } from '../../src/utils/digest.js';

describe('nested volatile argument normalization', () => {
  it('uses the same argsDigest when only nested timeoutMs differs', () => {
    expect(argsDigest({ o: { timeoutMs: 1 } })).toBe(argsDigest({ o: { timeoutMs: 2 } }));
  });

  it('uses the same argsDigest when only nested maxBytes differs', () => {
    expect(argsDigest({ o: { maxBytes: 1024 } })).toBe(argsDigest({ o: { maxBytes: 2048 } }));
  });

  it('canonicalizes nested timeoutMs and maxBytes to the same shape', () => {
    const left = canonicalizeArgs({ o: { timeoutMs: 1, maxBytes: 100 } }, true);
    const right = canonicalizeArgs({ o: { timeoutMs: 2, maxBytes: 200 } }, true);
    expect(left).toEqual(right);
    expect(left).not.toEqual({ o: { timeoutMs: 1, maxBytes: 100 } });
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/digest.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/digest.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/digest.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

