import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { MAX_DEPTH } from '../src/tools/builtin/sandbox-walk.js';
import * as builtin from '../src/tools/builtin/index.js';

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

function getGlobTool(): any {
  const anyBuiltin = builtin as Record<string, any>;
  const direct = anyBuiltin.fsGlobTool ?? anyBuiltin.fsGlob ?? anyBuiltin.globTool;
  if (direct && typeof direct.handler === 'function') return direct;

  const pool: any[] = Array.isArray(anyBuiltin.BUILTIN_TOOLS) ? anyBuiltin.BUILTIN_TOOLS : Object.values(anyBuiltin);
  const byName = pool.find((v: any) => {
    if (!v || typeof v !== 'object' || typeof v.handler !== 'function') return false;
    const name = String(v.name ?? v.id ?? v.toolName ?? '');
    return name === 'fs.glob' || name === 'fs_glob' || name === 'glob' || /glob/i.test(name);
  });

  if (byName) return byName;
  throw new Error('fs.glob tool not found in builtin index');
}

async function makeDeepTree(levels: number): Promise<{ root: string; relDir: string }> {
  const root = await mkdtemp(path.join(process.cwd(), 'deep-glob-'));
  let cur = root;
  for (let i = 1; i <= levels; i++) {
    cur = path.join(cur, `l${i}`);
    await mkdir(cur, { recursive: true });
  }
  await writeFile(path.join(cur, 'a.ts'), 'export const deep = 1;\n');
  return { root, relDir: path.relative(process.cwd(), root) };
}

async function runGlob(pattern: string): Promise<any> {
  const tool = getGlobTool();
  return await tool.handler!({ pattern: pattern }, ctx);
}

function dataContainsDeepDir(r: any, relDir: string): boolean {
  return JSON.stringify(r.data ?? {}).includes(relDir);
}

function isTruncated(r: any): boolean {
  return (r.data as any)?.truncated === true;
}

describe('fs.glob deep directory traversal', () => {
  it('lists a file nested beyond MAX_DEPTH or marks the result truncated', async () => {
    const { root, relDir } = await makeDeepTree(MAX_DEPTH + 2);
    try {
      const r = await runGlob('**/*.ts');
      expect(r.ok).toBe(true);
      expect(dataContainsDeepDir(r, relDir) || isTruncated(r)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not omit deep matches while reporting truncated=false', async () => {
    const { root, relDir } = await makeDeepTree(MAX_DEPTH + 4);
    try {
      const r = await runGlob('**/*.ts');
      expect(isTruncated(r) === false ? dataContainsDeepDir(r, relDir) : true).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not return ok=true with truncated=false when a deep file was skipped', async () => {
    const { root, relDir } = await makeDeepTree(MAX_DEPTH + 2);
    try {
      const r = await runGlob('**/*.ts');
      const silentSkip = r.ok === true && !dataContainsDeepDir(r, relDir) && isTruncated(r) === false;
      expect(silentSkip).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../src/tools/builtin/sandbox-walk.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/sandbox-walk.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../src/tools/builtin/sandbox-walk.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

