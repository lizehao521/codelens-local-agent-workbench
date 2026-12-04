import { describe, expect, it } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { probeSandboxWritable } from '../../src/utils/sandbox-probe.js';

function makeMissingRoot() {
  const parentAbs = join(
    process.cwd(),
    `nonexistent-sandbox-probe-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const rootAbs = join(parentAbs, 'nested', 'root');
  const rootRel = relative(process.cwd(), rootAbs);
  return { parentAbs, rootAbs, rootRel };
}

describe('sandbox probe missing root', () => {
  it('returns false for a non-existent sandbox root when ttlMs is 0', () => {
    const { parentAbs, rootAbs, rootRel } = makeMissingRoot();
    try {
      expect(existsSync(rootAbs)).toBe(false);
      expect(probeSandboxWritable(rootRel, 0)).toBe(false);
    } finally {
      rmSync(parentAbs, { recursive: true, force: true });
    }
  });

  it('does not create the non-existent sandbox root directory', () => {
    const { parentAbs, rootAbs, rootRel } = makeMissingRoot();
    try {
      probeSandboxWritable(rootRel, 0);
      expect(existsSync(rootAbs)).toBe(false);
    } finally {
      rmSync(parentAbs, { recursive: true, force: true });
    }
  });

  it('does not create a missing ancestor for a nested sandbox root', () => {
    const { parentAbs, rootRel } = makeMissingRoot();
    try {
      expect(existsSync(parentAbs)).toBe(false);
      probeSandboxWritable(rootRel, 0);
      expect(existsSync(parentAbs)).toBe(false);
    } finally {
      rmSync(parentAbs, { recursive: true, force: true });
    }
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/sandbox-probe.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/sandbox-probe.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/sandbox-probe.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

