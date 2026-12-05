import { afterEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { httpRequestTool } from '../../src/tools/builtin/http-request.tool.js';

// 被测工具走的是 node:https 的 https.request（不是 globalThis.fetch），SSRF 校验还会用
// node:dns 解析域名。原用例 mock 了 fetch，完全打不到真实代码路径，于是穿透到真实外网；
// 本机无外网时请求必然失败（r.ok=false）。以下两个模块级 mock 让 valid 用例彻底不触网：
//   1) node:dns  —— dns.promises.lookup 直接返回一个公网地址，跳过真实 DNS；
//   2) node:https —— request 立即回一个伪造的 200 IncomingMessage（含 data/end）。
vi.mock('node:dns', () => {
  const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
  return {
    default: { promises: { lookup } },
    promises: { lookup },
  };
});

vi.mock('node:https', async () => {
  const { EventEmitter } = await import('node:events');
  const request = vi.fn((_options: unknown, callback: (res: any) => void) => {
    const req: any = new EventEmitter();
    req.setTimeout = vi.fn();
    req.write = vi.fn();
    req.destroy = vi.fn();
    req.end = vi.fn(() => {
      const res: any = new EventEmitter();
      res.statusCode = 200;
      res.headers = { 'content-type': 'text/plain' };
      // 先让调用方挂上 data/end 处理器，再异步吐出响应体。
      callback(res);
      process.nextTick(() => {
        res.emit('data', Buffer.from('ok'));
        res.emit('end');
      });
    });
    return req;
  });
  return { default: { request }, request };
});

// 只清调用记录，不动上面的模块 mock 实现（restoreAllMocks 会把 vi.fn 的实现也清掉）。
afterEach(() => {
  vi.clearAllMocks();
});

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
    // 走 node:dns / node:https 的模块 mock，不触网：DNS 返回公网地址，
    // https.request 回伪造的 200 text/plain 响应（body='ok'）。
    const r = await httpRequestTool.handler!({
      url: 'https://example.com',
      method: 'GET',
      headers: { 'x-test': 'ok' },
      timeoutMs: 1000,
    }, makeCtx());

    expect(r.ok).toBe(true);
    expect(r.error).toBeUndefined();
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
