import { describe, expect, it } from 'vitest';
import { jsonFormatTool } from '../../src/tools/builtin/json-format.tool.js';

const input = JSON.stringify({ items: [10, 20, 30] });

function ctx() {
  return {
    sessionId: 'sess-json-pointer',
    toolCallId: 'tool-json-pointer',
    callId: 'call-json-pointer',
    iteration: 1,
    sandboxRoot: process.cwd(),
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

async function callWithPath(path: string) {
  return jsonFormatTool.handler!({ input: input, mode: 'pretty', path: path }, ctx());
}

function expectNotFound(r: Awaited<ReturnType<typeof callWithPath>>) {
  expect(r.ok).toBe(false);
  expect(r.error).toBeDefined();
  expect(r.error?.kind === 'not_found' || r.error?.kind === 'invalid_args').toBe(true);
}

describe('JSON Pointer array index syntax', () => {
  it('rejects an empty array index token while resolving a canonical index', async () => {
    const canonical = await callWithPath('/items/1');
    expect(canonical.ok).toBe(true);

    const r = await callWithPath('/items/');
    expectNotFound(r);
  });

  it('rejects a leading-zero array index token', async () => {
    const r = await callWithPath('/items/01');
    expectNotFound(r);
  });

  it('rejects a decimal array index token', async () => {
    const r = await callWithPath('/items/1.0');
    expectNotFound(r);
  });

  it('rejects an exponent array index token', async () => {
    const r = await callWithPath('/items/1e0');
    expectNotFound(r);
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/json-format.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/json-format.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/json-format.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'json-format.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/json-format.tool.js')) as Record<string, unknown>;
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
