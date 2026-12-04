// D5/D6：HTTP 层护栏 —— 请求超时（防 UI 永久挂起）与客户端密钥脱敏清单对齐。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { get, redactSecrets, send, REQUEST_TIMEOUT_MS } from '../src/services/api-http';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('D5 请求超时', () => {
  it('无响应 → 超时信号中止（不再永久挂起）', async () => {
    vi.stubGlobal('fetch', vi.fn((_input: string | URL, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      })));
    await expect(get('/slow', { timeoutMs: 30 })).rejects.toThrow();
  });

  it('send 同样带超时信号', async () => {
    let sawSignal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL, init?: RequestInit) => {
      sawSignal = init?.signal;
      return new Response('{}', { status: 200 });
    }));
    await send('/x', { a: 1 });
    expect(sawSignal).toBeTruthy();
    expect(REQUEST_TIMEOUT_MS).toBe(60_000);
  });
});

describe('D6 客户端脱敏清单与服务端对齐', () => {
  it('credential/passwd/private_key 字段与文本都打码', () => {
    const out = redactSecrets({
      credential: 'c-1',
      passwd: 'p-1',
      private_key: 'k-1',
      apiKey: 'a-1',
      nested: { authorization: 'Bearer x', note: 'private_key=raw-1' },
    }) as Record<string, unknown>;
    expect(out.credential).toBe('***REDACTED***');
    expect(out.passwd).toBe('***REDACTED***');
    expect(out.private_key).toBe('***REDACTED***');
    expect(out.apiKey).toBe('***REDACTED***');
    expect((out.nested as Record<string, unknown>).authorization).toBe('***REDACTED***');
    expect(String((out.nested as Record<string, unknown>).note)).toContain('***REDACTED***');
  });

  it('普通业务字段不误伤', () => {
    const out = redactSecrets({ sessionId: 's-1', limit: 20, title: '正常标题' });
    expect(out).toEqual({ sessionId: 's-1', limit: 20, title: '正常标题' });
  });
});
