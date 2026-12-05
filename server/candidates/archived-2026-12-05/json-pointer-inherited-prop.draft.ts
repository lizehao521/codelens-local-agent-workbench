import { describe, expect, it } from 'vitest';
import process from 'node:process';
import { jsonFormatTool } from '../src/tools/builtin/json-format.tool.js';

const ctx = {
  sessionId: 'session-1',
  toolCallId: 'call-1',
  callId: 'call-1',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

describe('jsonFormatTool JSON Pointer 不应命中原型链属性', () => {
  it('输入 {} 时 path /toString 报未命中', async () => {
    const r = await jsonFormatTool.handler!({ input: '{}', path: '/toString' }, ctx);
    const kind = r.error?.kind;
    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
    expect(kind === 'not_found' || kind === 'invalid_args').toBe(true);
  });

  it('输入 {} 时 path /__proto__ 报未命中', async () => {
    const r = await jsonFormatTool.handler!({ input: '{}', path: '/__proto__' }, ctx);
    const kind = r.error?.kind;
    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
    expect(kind === 'not_found' || kind === 'invalid_args').toBe(true);
  });

  it('嵌套对象里 path /a/constructor 也报未命中', async () => {
    const r = await jsonFormatTool.handler!({ input: '{"a":{}}', path: '/a/constructor' }, ctx);
    const kind = r.error?.kind;
    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
    expect(kind === 'not_found' || kind === 'invalid_args').toBe(true);
  });

  it('对象自身拥有的 toString 键仍然可以命中', async () => {
    const r = await jsonFormatTool.handler!({ input: '{"toString":5}', path: '/toString' }, ctx);
    expect(r.ok).toBe(true);
    expect(r.error).toBeUndefined();
  });
});
