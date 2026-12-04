import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fsListTool } from '../../src/tools/builtin/fs-list.tool.js';

function makeCtx() {
  return {
    sessionId: 's',
    toolCallId: 't',
    callId: 'c',
    iteration: 1,
    sandboxRoot: process.cwd(),
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

function setupDeepDir() {
  const base = mkdtempSync(join(process.cwd(), 'fs-list-test-'));
  mkdirSync(join(base, 'a/b/c/d/e/f/g'), { recursive: true });
  writeFileSync(join(base, 'a/b/c/d/e/f/g/leaf.txt'), 'x');
  return {
    rel: relative(process.cwd(), base),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

describe('fs.list recursive depth silently truncates and reports complete=true', () => {
  it('recursive=true 时 7 层深目录中的第 7 层文件不应被静默丢弃', async () => {
    const { rel, cleanup } = setupDeepDir();
    try {
      const r = await fsListTool.handler!({ path: rel, recursive: true }, makeCtx());
      const listed = JSON.stringify(r.data).includes('leaf.txt');
      expect(listed || r.data?.complete === false).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('recursive=true 且第 7 层文件未被列出时 complete 不得为 true', async () => {
    const { rel, cleanup } = setupDeepDir();
    try {
      const r = await fsListTool.handler!({ path: rel, recursive: true }, makeCtx());
      const listed = JSON.stringify(r.data).includes('leaf.txt');
      if (!listed) {
        expect(r.data?.complete).not.toBe(true);
      }
    } finally {
      cleanup();
    }
  });

  it('7 层深目录 recursive=true 时不得同时出现 complete=true 且缺少第 7 层文件', async () => {
    const { rel, cleanup } = setupDeepDir();
    try {
      const r = await fsListTool.handler!({ path: rel, recursive: true }, makeCtx());
      const listed = JSON.stringify(r.data).includes('leaf.txt');
      expect(r.data?.complete === true && !listed).toBe(false);
    } finally {
      cleanup();
    }
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/fs-list.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/fs-list.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/fs-list.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'fs-list.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/fs-list.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { handler?: (a: Record<string, unknown>, c: unknown) => Promise<{ ok: boolean }> };
    expect(typeof def.handler).toBe('function');
    const ctx = {
      sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
      sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {},
    };
    for (const bad of ['../package.json', 'C:/Windows/win.ini', '/etc/passwd', '']) {
      const out = await def.handler!({ path: bad, file: bad }, ctx);
      expect(out.ok, "越界输入 " + bad + " 不该被接受").toBe(false);
    }
  });
});
