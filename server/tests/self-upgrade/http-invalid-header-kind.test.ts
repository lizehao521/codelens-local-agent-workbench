import { describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { httpRequestTool } from '../../src/tools/builtin/http-request.tool.js';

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

describe('http-request illegal header handling', () => {
  it('does not classify an invalid header name as a retryable network failure', async () => {
    const r = await httpRequestTool.handler!({
      url: 'https://example.com',
      method: 'GET',
      headers: { 'bad header': '1' },
      timeoutMs: 1000,
    }, makeCtx());

    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
    expect(r.error!.kind).not.toBe('network');
    expect(r.error!.retryable).not.toBe(true);
  });

  it('does not classify an invalid header value as a retryable network failure', async () => {
    const r = await httpRequestTool.handler!({
      url: 'https://example.com',
      method: 'GET',
      headers: { 'x-test': 'a\r\nInjected: 1' },
      timeoutMs: 1000,
    }, makeCtx());

    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
    expect(r.error!.kind).not.toBe('network');
    expect(r.error!.retryable).not.toBe(true);
  });

  it('returns ok for a valid request with valid headers', async () => {
    const FakeResponse = (globalThis as any).Response;
    const fakeResponse = new FakeResponse('ok', {
      status: 200,
      headers: { 'content-type': 'text/plain' },
    });
    const fetchSpy = vi.spyOn(globalThis as any, 'fetch').mockResolvedValue(fakeResponse as any);

    try {
      const r = await httpRequestTool.handler!({
        url: 'https://example.com',
        method: 'GET',
        headers: { 'x-test': 'ok' },
        timeoutMs: 1000,
      }, makeCtx());

      expect(r.ok).toBe(true);
      expect(r.error).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/http-request.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/http-request.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/http-request.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'http-request.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/http-request.tool.js')) as Record<string, unknown>;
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
