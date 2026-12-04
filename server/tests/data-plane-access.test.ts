/**
 * D6/D21 判据：运行/轨迹/检查点数据面必须做设备归属校验。
 *
 * 覆盖三面（均走真实 service + SQLite）：
 *  - runs：同设备 200、跨设备 403、无令牌 403、列表按 sessionId 校验；
 *  - traces：列表只返回本设备会话的轨迹，无令牌返回空集；明细跨设备 403；
 *  - checkpoints：全局列表按设备过滤，无令牌空集；显式跨会话 403。
 */

import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';
import { RunResumeService } from '../src/services/agent/run-resume.service.js';
import { CheckpointService } from '../src/services/tx/checkpoint.service.js';
import { TraceService } from '../src/services/observability/trace.service.js';
import { RunsController } from '../src/controllers/runs.controller.js';
import { TracesController } from '../src/controllers/traces.controller.js';
import { CheckpointsController } from '../src/controllers/checkpoints.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const TOKEN_A = 'dt_device_a';
const TOKEN_B = 'dt_device_b';

let db: Db;
let sessions: SessionRepository;
let sessionA: string;
let sessionB: string;
let root: string;

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { res.statusCode = code; return res; },
    json(body: unknown) { res.body = body; return res; },
  };
  return res;
}

function mockReq(opts: {
  params?: Record<string, string>;
  query?: Record<string, string>;
  token?: string;
  body?: unknown;
}) {
  const headers: Record<string, string> = opts.token ? { 'x-device-token': opts.token } : {};
  return {
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: opts.body ?? {},
    header(name: string) { return headers[name.toLowerCase()]; },
  } as never;
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'codelens-d6-'));
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  sessionA = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(TOKEN_A) }).id;
  sessionB = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(TOKEN_B) }).id;
  await mkdir(path.join(root, 'ws'), { recursive: true });
  await writeFile(path.join(root, 'ws', 'a.txt'), 'a', 'utf8');
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('runs 数据面归属', () => {
  function build() {
    const ckpt = new CheckpointService({
      db,
      sandboxRoot: path.join(root, 'ws'),
      enabled: true,
      maxFiles: 0,
      maxBytes: 0,
      blobRoot: path.join(root, 'blobs'),
    });
    const runs = new RunStateService(db);
    runs.start({ runId: 'run-a', sessionId: sessionA, provider: 'p', model: 'm', channel: null });
    runs.start({ runId: 'run-b', sessionId: sessionB, provider: 'p', model: 'm', channel: null });
    return new RunsController(runs, ckpt, new RunResumeService(runs, ckpt), sessions);
  }

  it('同设备可读、跨设备/无令牌 403', () => {
    const controller = build();
    const res = mockRes();
    controller.get(mockReq({ params: { runId: 'run-a' }, token: TOKEN_A }), res);
    expect(res.body).toHaveProperty('state');

    expect(() => controller.get(mockReq({ params: { runId: 'run-b' }, token: TOKEN_A }), mockRes()))
      .toThrow(/无权访问/);
    expect(() => controller.get(mockReq({ params: { runId: 'run-a' } }), mockRes()))
      .toThrow(/无权访问/);
  });

  it('列表按 sessionId 校验归属', () => {
    const controller = build();
    const ok = mockRes();
    controller.list(mockReq({ query: { sessionId: sessionA }, token: TOKEN_A }), ok);
    expect((ok.body as { runs: unknown[] }).runs.length).toBe(1);

    expect(() => controller.list(mockReq({ query: { sessionId: sessionB }, token: TOKEN_A }), mockRes()))
      .toThrow(/无权访问/);
  });
});

describe('traces 数据面归属', () => {
  it('列表只返回本设备会话；无令牌为空集；明细跨设备 403', () => {
    const traces = new TraceService({ db, enabled: true });
    traces.startTrace(sessionA, 'trace-a');
    traces.startTrace(sessionB, 'trace-b');
    const controller = new TracesController(traces, sessions);

    const own = mockRes();
    controller.list(mockReq({ token: TOKEN_A }), own);
    const rows = (own.body as { traces: Array<{ sessionId: string }> }).traces;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.sessionId).toBe(sessionA);

    const anonymous = mockRes();
    controller.list(mockReq({}), anonymous);
    expect((anonymous.body as { traces: unknown[] }).traces).toEqual([]);

    const traceB = (db.get<{ id: string }>('SELECT id FROM agent_traces WHERE session_id = ?', [sessionB]))!;
    expect(() => controller.list(mockReq({ query: { traceId: traceB.id }, token: TOKEN_A }), mockRes()))
      .toThrow(/无权访问/);
  });
});

describe('checkpoints 数据面归属', () => {
  function build() {
    const ckpt = new CheckpointService({
      db,
      sandboxRoot: path.join(root, 'ws'),
      enabled: true,
      maxFiles: 0,
      maxBytes: 0,
      blobRoot: path.join(root, 'blobs'),
    });
    return { ckpt, controller: new CheckpointsController(ckpt, sessions) };
  }

  it('全局列表按设备过滤；无令牌空集；显式跨会话 403', async () => {
    const { ckpt, controller } = build();
    await ckpt.capture(sessionA);
    await ckpt.capture(sessionB);

    const own = mockRes();
    controller.list(mockReq({ token: TOKEN_A }), own);
    const rows = (own.body as { checkpoints: Array<{ sessionId: string }> }).checkpoints;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.sessionId).toBe(sessionA);

    const anonymous = mockRes();
    controller.list(mockReq({}), anonymous);
    expect((anonymous.body as { checkpoints: unknown[] }).checkpoints).toEqual([]);

    expect(() => controller.list(mockReq({ query: { sessionId: sessionB }, token: TOKEN_A }), mockRes()))
      .toThrow(/无权访问/);
  });
});
