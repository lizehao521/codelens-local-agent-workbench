import { describe, expect, it } from 'vitest';
import { jsonFormatTool } from '../src/tools/builtin/json-format.tool.js';

function ctx() {
  return {
    sessionId: 'sess-json-pointer-proto',
    toolCallId: 'tool-json-pointer-proto',
    callId: 'call-json-pointer-proto',
    iteration: 1,
    sandboxRoot: process.cwd(),
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

async function call(input: string, path: string) {
  return jsonFormatTool.handler!({ input, mode: 'pretty', path }, ctx());
}

function expectNotFound(result: Awaited<ReturnType<typeof call>>) {
  expect(result.ok).toBe(false);
  expect(result.error).toBeDefined();
  expect(result.error?.kind === 'not_found' || result.error?.kind === 'invalid_args').toBe(true);
}

/**
 * JSON Pointer 必须只命中自有属性。
 * 历史缺口：resolvePointer 用 `segment in current`，`in` 会遍历原型链，
 * 导致 /toString、/__proto__ 命中 Object.prototype 上的继承属性（安全缺口）。
 * 修复：改用 Object.prototype.hasOwnProperty.call 门控。本判据锁死该边界，防回归。
 */
describe('JSON Pointer 不应命中原型链继承属性', () => {
  it('根对象 /toString 报未命中', async () => {
    expectNotFound(await call('{}', '/toString'));
  });

  it('根对象 /__proto__ 报未命中', async () => {
    expectNotFound(await call('{}', '/__proto__'));
  });

  it('根对象 /constructor 报未命中', async () => {
    expectNotFound(await call('{}', '/constructor'));
  });

  it('嵌套对象 /a/constructor 报未命中', async () => {
    expectNotFound(await call('{"a":{}}', '/a/constructor'));
  });

  it('嵌套对象 /a/__proto__ 报未命中', async () => {
    expectNotFound(await call('{"a":{}}', '/a/__proto__'));
  });

  it('正常自有属性仍可提取（防过度拦截）', async () => {
    const r = await call('{"a":{"b":1}}', '/a/b');
    expect(r.ok).toBe(true);
  });

  it('数组索引仍可提取（防过度拦截）', async () => {
    const r = await call('[10,20,30]', '/1');
    expect(r.ok).toBe(true);
  });
});
