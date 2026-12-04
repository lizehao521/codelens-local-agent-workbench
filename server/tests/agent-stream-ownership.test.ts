/**
 * X2：/agent/stream 会话归属校验 —— 带 device_token_hash 的会话只接受属主设备。
 * 闭环遗留项：E7 曾标注「多用户/远程部署前置条件」，本次落地为可执行校验；
 * 无归属（hash=null）与无会话的请求保持原语义（本地单用户兼容）。
 */
import { describe, expect, it } from 'vitest';
import { AgentController } from '../src/controllers/agent.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const TOKEN = 'dt_owner';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';

function makeController(deviceHash: string | null) {
  const loop = {
    sessionExists: () => true,
    run: async () => { throw new Error('不应走到 run'); },
  };
  const abortRegistry = { register: () => {}, resolve: () => undefined };
  const fallbackBudget = {};
  return new AgentController(
    loop as never,
    abortRegistry as never,
    fallbackBudget as never,
    undefined,
    { get: () => ({ device_token_hash: deviceHash }) } as never,
  );
}

function makeReq(headers: Record<string, string> = {}) {
  return {
    body: { message: 'hi', sessionId: SESSION_ID, provider: 'nvidia', model: 'm' },
    header: (k: string) => headers[k.toLowerCase() as string] ?? headers[k] ?? undefined,
    ip: '127.0.0.1',
    on: () => {},
  } as never;
}

describe('X2 会话归属校验', () => {
  it('属主令牌匹配 → 放行到会话存在性检查（不在此抛 403）', async () => {
    const c = makeController(sha256Hex(TOKEN));
    const res = { on: () => {}, off: () => {} } as never;
    // 归属通过 = 不抛 FORBIDDEN（后续 stub 链可能在 SSE 层报错，与归属无关）
    const err = await c.stream(makeReq({ 'X-Device-Token': TOKEN }), res).catch((e: unknown) => e as { code?: string });
    expect(err?.code).not.toBe('FORBIDDEN');
  });

  it('令牌缺失/不匹配 → 403 FORBIDDEN', async () => {
    const c = makeController(sha256Hex(TOKEN));
    const res = { on: () => {}, off: () => {} } as never;
    await expect(c.stream(makeReq({}), res)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    await expect(c.stream(makeReq({ 'X-Device-Token': 'wrong' }), res)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('无归属会话（hash=null）→ 不校验（本地单用户兼容）', async () => {
    const c = makeController(null);
    const res = { on: () => {}, off: () => {} } as never;
    const err = await c.stream(makeReq({}), res).catch((e: unknown) => e as { code?: string });
    expect(err?.code).not.toBe('FORBIDDEN');
  });
});
