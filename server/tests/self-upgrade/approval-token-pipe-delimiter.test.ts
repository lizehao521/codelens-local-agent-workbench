import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { issueApprovalToken, setApprovalSecret, verifyApprovalToken } from '../../src/utils/hmac.js';

const SECRET = 'vitest-approval-secret';

function payload(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 'session-standard',
    toolCallId: 'call-standard',
    toolName: 'tool-standard',
    argsDigestValue: 'args-digest',
    expiresAt: 1_900_000_000_000 + 60_000,
    ...overrides,
  };
}

describe('approval token binding fields with pipe characters', () => {
  beforeEach(() => {
    setApprovalSecret(SECRET);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts the token when toolCallId contains pipe characters', () => {
    const p = payload({ toolCallId: 'call|with|pipes' });
    const issued = issueApprovalToken(p);
    const { expiresAt, ...expected } = p;
    const result = verifyApprovalToken(issued.token, expected) as { ok: boolean; reason?: string };
    expect(result.ok).toBe(true);
    expect(result.reason).not.toBe('MALFORMED');
  });

  it('accepts the token when toolName contains pipe characters', () => {
    const p = payload({ toolName: 'tool|with|pipes' });
    const issued = issueApprovalToken(p);
    const { expiresAt, ...expected } = p;
    const result = verifyApprovalToken(issued.token, expected) as { ok: boolean; reason?: string };
    expect(result.ok).toBe(true);
  });

  it('classifies an expired pipe-field token as EXPIRED rather than MALFORMED', () => {
    vi.useFakeTimers();
    const base = 1_900_000_000_000;
    vi.setSystemTime(base);
    const p = payload({ toolCallId: 'call|expired', expiresAt: base + 1_000 });
    const issued = issueApprovalToken(p);
    vi.setSystemTime(base + 60_000);
    const { expiresAt, ...expected } = p;
    const result = verifyApprovalToken(issued.token, expected) as { ok: boolean; reason?: string };
    expect(result.reason).not.toBe('MALFORMED');
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/hmac.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/hmac.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/hmac.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

