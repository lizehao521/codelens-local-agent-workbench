/**
 * A-4.3 判据 1/2（A43-A-5）：JUDGE_DEEP_ALLOW_CLIENT_KEY=0 时，
 * 顶层 body.baseUrl 必须和 credentials 一样被拒绝，否则服务端 key 会被
 * 发到攻击者指定的端点（SSRF + key 泄露）。
 *
 * 复用 tests/judge-deep-api.test.ts 的 FakeLlm + createRuntime HTTP 基建。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { FakeLlm } from '../tests/fixtures/fake-llm.js';

let runtime: Runtime;
let fake: FakeLlm;
let server: http.Server;
let base: string;
let tmpRoot: string;
let sessionId: string;

async function post(urlPath: string, body: unknown): Promise<{ status: number; body: any }> {
  const res = await fetch(`${base}${urlPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-a43-baseurl-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'api.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake = await FakeLlm.start();

  sessionId = 'sess-a43-1';
  const now = Date.now();
  runtime.db.run(
    `INSERT INTO sessions (id, title, provider, model, channel_mode, degraded, message_count, total_tokens, created_at, updated_at)
     VALUES (?, ?, 'custom', 'fake-model', 'auto', 0, 2, 0, ?, ?)`,
    [sessionId, 'baseUrl 审计', now, now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES ('a1', ?, 1, 'user', ?, 10, 0, ?)`,
    [sessionId, '把日志按天轮转并压缩', now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES ('a2', ?, 2, 'assistant', ?, 20, 0, ?)`,
    [sessionId, '已完成：按天切割并 gzip 归档。', now],
  );
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await fake.close();
  await runtime.close();
  delete process.env.JUDGE_DEEP_ALLOW_CLIENT_KEY;
  const dir = tmpRoot;
  setImmediate(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } });
});

function judgedRun(): number {
  const result = runtime.judge.judge(sessionId, {
    finishReason: 'stop', iteration: 2, tokenBudget: 200_000,
    usage: { promptTokens: 100, completionTokens: 50 }, circuitOpened: false,
  });
  return result.runId!;
}

describe('A43-A-5: 关闭客户端凭证时顶层 baseUrl 不得绕过', () => {
  it('A43-A-5a: ALLOW_CLIENT_KEY=0 + 顶层 baseUrl（无 credentials）必须 400', async () => {
    process.env.JUDGE_DEEP_ALLOW_CLIENT_KEY = '0';
    const parent = judgedRun();
    const res = await post(`/api/v1/judge/runs/${parent}/deep-judge`, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('JUDGE_DEEP_CLIENT_KEY_NOT_ALLOWED');
    expect(fake.requests).toHaveLength(0);
  });

  it('A43-A-5b: ALLOW_CLIENT_KEY=0 + credentials.baseUrl 仍须 400（回归保护）', async () => {
    process.env.JUDGE_DEEP_ALLOW_CLIENT_KEY = '0';
    const parent = judgedRun();
    const res = await post(`/api/v1/judge/runs/${parent}/deep-judge`, {
      provider: 'custom', model: 'fake-model',
      credentials: { baseUrl: fake.baseUrl },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('JUDGE_DEEP_CLIENT_KEY_NOT_ALLOWED');
    expect(fake.requests).toHaveLength(0);
  });

  it('回归: 默认允许客户端凭证时，顶层 baseUrl 正常深判（不误伤）', async () => {
    delete process.env.JUDGE_DEEP_ALLOW_CLIENT_KEY;
    const parent = judgedRun();
    fake.script([{ text: '{"verdict":"pass","score":0.9,"reasons":["ok"]}' }]);
    const res = await post(`/api/v1/judge/runs/${parent}/deep-judge`, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl,
      credentials: { apiKey: 'sk-client-key' },
    });
    expect(res.status).toBe(200);
    expect(fake.requests.length).toBeGreaterThan(0);
  });
});
