import { describe, expect, it } from 'vitest';
import { fullTestVerdict } from '../../src/tools/builtin/full-test-policy.js';

describe('full test policy rejects full-suite invocations', () => {
  it('rejects node vitest.mjs invoked with --run', () => {
    const verdict = fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', '--run']);
    expect(verdict).not.toBeNull();
  });

  it('rejects node vitest.mjs invoked with --run and extra args', () => {
    const verdict = fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', '--run', '--reporter=dot']);
    expect(verdict).not.toBeNull();
  });

  it('rejects npm run test:ci which runs the full suite', () => {
    const verdict = fullTestVerdict('npm', ['run', 'test:ci']);
    expect(verdict).not.toBeNull();
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/tools/builtin/full-test-policy.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/full-test-policy.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/tools/builtin/full-test-policy.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

