/**
 * D2/D7 回归：run 必须在所有失败出口收口为终态，不能永久停留在 running。
 *
 *  - D2：上游错误（超时/5xx/连接拒绝）只发 SSE error、不再补 done，但 DB 的
 *    agent_runs.status / ended_at 必须落 error 终态（由 agent-stage-timeout 覆盖）。
 *  - D7：流进行中删除会话 → 后续写消息会撞 FOREIGN KEY；不得把外键错误当
 *    INTERNAL_ERROR 抛给用户，run 必须收口为 aborted。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { postJson, runAgentStream } from './fixtures/agent-http.js';

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server | undefined;
let base: string;
let tmpRoot: string;

beforeAll(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-run-terminal-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'terminal.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  fake = await FakeLlm.start();
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => {
      server!.close(() => resolve());
      server!.closeAllConnections();
    });
  }
  await fake?.close();
  await runtime?.close();
  try {
    rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* best-effort */
  }
});

describe('D7 流进行中删除会话', () => {  it(
    '删除会话后 run 收口为 aborted，且不下发 FOREIGN KEY / INTERNAL_ERROR',
    { timeout: 30_000 },
    async () => {
      const created = await postJson(base, '/api/v1/sessions', {
        provider: 'custom',
        model: 'fake-model-1',
      });
      const sessionId = created.body?.session?.id as string;
      expect(sessionId).toBeTruthy();

      // 上游延迟 500ms 再回 tool_call：留出「流进行中删除会话」的窗口。
      fake.script([
        {
          toolCall: { id: 'call_d7', name: 'fs_read', arguments: '{"path":"x.txt"}' },
          delayMs: 500,
        },
      ]);

      const events: SseEvent[] = [];
      const streamPromise = runAgentStream(
        base,
        {
          sessionId,
          provider: 'custom',
          customBaseUrl: fake.baseUrl,
          model: 'fake-model-1',
          apiKey: 'test-key-d7',
          message: '删除会话竞态',
          channelMode: 'native',
          tools: [],
          maxIterations: 5,
          temperature: 0,
          maxTokens: 128,
        },
        (event) => {
          events.push(event);
        },
        undefined, created.body?.deviceToken as string | undefined, // X2：带归属会话须属主令牌
      );

      // 等上游请求真正发出（此时 user 消息已落库），再删除会话。
      const deadline = Date.now() + 3000;
      while (fake.requests.length === 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(fake.requests.length).toBeGreaterThan(0);

      runtime.db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);

      const { status } = await streamPromise;
      expect(status).toBe(200);

      const internal = events.find(
        (e) => e.name === 'error' && /FOREIGN KEY|INTERNAL_ERROR/i.test(JSON.stringify(e.data)),
      );
      expect(internal).toBeUndefined();

      const done = events.find((e) => e.name === 'done');
      expect(done?.data.finishReason).toBe('aborted');

      const runId = events.find((e) => e.name === 'stage')?.data.runId as string;
      expect(runId).toBeTruthy();
      const row = runtime.db.get<{ status: string; ended_at: number | null }>(
        'SELECT status, ended_at FROM agent_runs WHERE run_id = ?',
        [runId],
      );
      expect(row?.status).toBe('aborted');
      expect(row?.ended_at).toBeGreaterThan(0);
    },
  );
});

describe('D10 done.toolCallCount 按 run 统计', () => {
  it('同一会话第二次 run 不含第一次的工具调用', { timeout: 30_000 }, async () => {
    const created = await postJson(base, '/api/v1/sessions', { provider: 'custom', model: 'fake-model-1' });
    const sessionId = created.body?.session?.id as string;
    const body = (message: string) => ({
      sessionId, provider: 'custom', customBaseUrl: fake.baseUrl, model: 'fake-model-1',
      apiKey: 'test-key-d10', message, channelMode: 'native' as const, tools: [], maxIterations: 5,
      temperature: 0, maxTokens: 128,
    });

    fake.script([
      { toolCall: { id: 'call_d10', name: 'fs_read', arguments: '{"path":"x.txt"}' } },
      { text: '第一次完成' },
    ]);
    const first: SseEvent[] = [];
    await runAgentStream(base, body('第一次'), (e) => first.push(e), undefined, created.body?.deviceToken as string | undefined);
    expect(first.find((e) => e.name === 'done')?.data.toolCallCount).toBe(1);

    fake.script([{ text: '第二次完成' }]);
    const second: SseEvent[] = [];
    await runAgentStream(base, body('第二次'), (e) => second.push(e), undefined, created.body?.deviceToken as string | undefined);
    expect(second.find((e) => e.name === 'done')?.data.toolCallCount).toBe(0);
  });
});
