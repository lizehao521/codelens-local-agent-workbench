import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ApprovalRepository } from '../src/services/memory/approval.repository.js';
import { RecoveryService } from '../src/services/recovery.service.js';
import { SessionsController } from '../src/controllers/sessions.controller.js';
import { sha256Hex } from '../src/utils/hash.js';
import { AppError } from '../src/utils/errors.js';

/**
 * A-4.2 督导判据：会话恢复码重生的设备归属校验（AUDIT-018 补齐）。
 *
 * A42-1（红基线）：regenerateRecoveryCode 是唯一没调 assertOwned 的会话级端点。
 * 知道 session UUID 但无设备令牌的攻击者，可 POST /sessions/:id/recovery-code
 * 重生恢复码——新码直接回给调用方，等于劫持会话（绕过 detail/patch/remove 都有的
 * AUDIT-018 归属闸）。修复：controller 在 regenerate 前调 this.assertOwned(session, req)。
 */

const DEVICE_A = sha256Hex('device-A-secret');
let dir: string;
let db: Db;
let controller: SessionsController;
let sessions: SessionRepository;
let ownedId: string;

function fakeReq(deviceHeader?: string): Request {
  return { params: { id: ownedId }, header: (name: string) => (name === 'X-Device-Token' ? deviceHeader : undefined) } as unknown as Request;
}
function fakeRes(): Response {
  return { json: () => undefined } as unknown as Response;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-a42-regen-'));
  db = createDb(path.join(dir, 'a42.db'));
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  const messages = new MessageRepository(db);
  const toolCalls = new ToolCallRepository(db);
  const approvals = new ApprovalRepository(db);
  controller = new SessionsController(sessions, messages, toolCalls, approvals, new RecoveryService(sessions));
  ownedId = sessions.create({ provider: 'openai', model: 'gpt-4o-mini', deviceTokenHash: DEVICE_A }).id;
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('A-4.2 会话恢复码重生归属判据', () => {
  it('A42-1: 无设备令牌重生他人会话恢复码必须 403', () => {
    expect(() => controller.regenerateRecoveryCode(fakeReq(undefined), fakeRes())).toThrow(
      expect.objectContaining({ code: 'SESSION_ACCESS_DENIED' }),
    );
  });

  it('A42-1b: 错误设备令牌重生必须 403', () => {
    expect(() => controller.regenerateRecoveryCode(fakeReq(sha256Hex('wrong-device')), fakeRes())).toThrow(
      expect.objectContaining({ code: 'SESSION_ACCESS_DENIED' }),
    );
  });

  it('回归: 正确设备令牌重生成功并返回新码', () => {
    let body: unknown;
    const res = { json: (b: unknown) => { body = b; } } as unknown as Response;
    controller.regenerateRecoveryCode(fakeReq('device-A-secret'), res); // header 是原始令牌，assertOwned 内部哈希
    expect(body).toMatchObject({ recoveryCode: expect.any(String) });
  });
});
