import { describe, expect, it } from 'vitest';
import { issueApprovalToken, setApprovalSecret, verifyApprovalToken } from '../src/utils/hmac.js';

const SECRET = 'test-secret-for-pipe';

function makePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Date.now();
  return {
    toolCallId: 'call-1',
    toolName: 'read_file',
    version: 'v1',
    issuedAt: now,
    expiresAt: now + 60_000,
    nonce: 'nonce-1',
    callId: 'call-1',
    sessionId: 'session-1',
    iat: now,
    exp: now + 60_000,
    timestamp: now,
    approvalId: 'approval-1',
    action: 'read',
    ttlMs: 60_000,
    ...overrides,
  };
}

function issueToken(payload: Record<string, unknown>): string {
  const fn: any = issueApprovalToken;
  return fn.length >= 2 ? fn(payload, SECRET) : fn(payload);
}

function verifyToken(token: string): any {
  const fn: any = verifyApprovalToken;
  return fn.length >= 2 ? fn(token, SECRET) : fn(token);
}

function setup(): void {
  setApprovalSecret(SECRET);
}

describe('approval token binding fields with pipe characters', () => {
  it('accepts an issued token when toolCallId contains pipe characters', () => {
    setup();
    const token = issueToken(makePayload({ toolCallId: 'call|with|pipes' }));
    const result = verifyToken(token);

    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
  });

  it('does not report MALFORMED for a valid token when toolName contains a pipe character', () => {
    setup();
    const token = issueToken(makePayload({ toolName: 'read|file' }));
    const result = verifyToken(token);

    expect(result.reason).not.toBe('MALFORMED');
    expect(result.ok).toBe(true);
  });

  it('accepts an issued token when both binding fields contain pipe characters', () => {
    setup();
    const token = issueToken(makePayload({ toolCallId: 'call|1', toolName: 'read|file' }));
    const result = verifyToken(token);

    expect(result.ok).toBe(true);
    expect(result.reason).not.toBe('MALFORMED');
  });
});
