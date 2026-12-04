import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveInSandbox, resolveInSandboxAsync } from '../../src/tools/builtin/path-jail.js';

function makeRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'path-jail-'));
}

describe('path-jail double-dot-prefixed names', () => {
  it('resolves a sandbox file named ..notes.md and allows reading it', () => {
    const root = makeRoot();
    try {
      const file = path.join(root, '..notes.md');
      fs.writeFileSync(file, 'notes');
      const verdict = (resolveInSandbox as any)(root, '..notes.md');
      expect(verdict.ok).toBe(true);
      expect(fs.readFileSync(verdict.absolutePath, 'utf8')).toBe('notes');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('resolves a sandbox directory named ..notesdir asynchronously', async () => {
    const root = makeRoot();
    try {
      fs.mkdirSync(path.join(root, '..notesdir'));
      const verdict = await (resolveInSandboxAsync as any)(root, '..notesdir');
      expect(verdict.ok).toBe(true);
      expect(fs.statSync(verdict.absolutePath).isDirectory()).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not produce PATH_OUTSIDE_SANDBOX for a double-dot-prefixed sandbox file', () => {
    const root = makeRoot();
    try {
      fs.writeFileSync(path.join(root, '..notes.md'), 'notes');
      const verdict = (resolveInSandbox as any)(root, '..notes.md');
      expect(JSON.stringify(verdict)).not.toContain('PATH_OUTSIDE_SANDBOX');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/tools/builtin/path-jail.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/path-jail.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/tools/builtin/path-jail.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

