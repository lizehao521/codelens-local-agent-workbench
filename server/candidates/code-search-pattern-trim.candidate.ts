import { describe, expect, it } from 'vitest';
import { codeSearchTool } from '../src/tools/builtin/code-search.tool.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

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

describe('code.search pattern 空白保留', () => {
  it('空白 pattern 应检索字面空格而不是被判为空', async () => {
    const file = path.join(process.cwd(), `vitest-blank-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
    fs.writeFileSync(file, '   \n');
    try {
      const result = await codeSearchTool.handler!(
        { pattern: '   ', path: path.relative(process.cwd(), file) },
        makeCtx(),
      );
      expect(result.ok).toBe(true);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });

  it('纯空白 pattern 遇到不存在的路径应报 not_found 而不是 invalid_args', async () => {
    const missing = `vitest-missing-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`;
    const result = await codeSearchTool.handler!(
      { pattern: '\t', path: missing },
      makeCtx(),
    );
    expect(result.ok).toBe(false);
    expect(result.error?.kind).toBe('not_found');
  });

  it('首尾空白 pattern 不应被 trim 后匹配无缩进行', async () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), 'vitest-code-search-'));
    const indented = path.join(dir, 'indented.txt');
    const plain = path.join(dir, 'plain.txt');
    fs.writeFileSync(indented, '    return indentedmarker;\n');
    fs.writeFileSync(plain, 'return plainmarker;\n');
    try {
      const result = await codeSearchTool.handler!(
        { pattern: '    return', path: path.relative(process.cwd(), dir) },
        makeCtx(),
      );
      const serialized = JSON.stringify(result.data ?? {});
      expect(serialized).toContain('indented');
      expect(serialized).not.toContain('plainmarker');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../src/tools/builtin/code-search.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/code-search.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../src/tools/builtin/code-search.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'code-search.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../src/tools/builtin/code-search.tool.js')) as Record<string, unknown>;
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
