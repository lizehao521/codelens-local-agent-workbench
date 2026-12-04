import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveApprovalSecret } from '../../src/utils/approval-secret.js';

type SecretOutcome =
  | { ok: true; value?: string; source?: string }
  | { ok: false; error: unknown };

function readApprovalSecret(envSecret: string, dataDir: string): SecretOutcome {
  try {
    const result = resolveApprovalSecret(envSecret, dataDir) as {
      value?: string;
      source?: string;
    };
    return { ok: true, value: result?.value, source: result?.source };
  } catch (error) {
    return { ok: false, error };
  }
}

function withTempDir(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'approval-secret-test-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('resolveApprovalSecret env secret length enforcement', () => {
  it('does not accept a one-byte env approval secret as-is', () => {
    withTempDir((dir) => {
      const outcome = readApprovalSecret('a', dir);

      if (!outcome.ok) {
        expect(outcome.error).toBeInstanceOf(Error);
        return;
      }

      expect(outcome.value).not.toBe('a');
      expect(outcome.value!.length).toBeGreaterThanOrEqual(32);
    });
  });

  it('does not return a three-byte env approval secret as the final secret', () => {
    withTempDir((dir) => {
      const outcome = readApprovalSecret('abc', dir);

      if (!outcome.ok) {
        expect(outcome.error).toBeInstanceOf(Error);
        return;
      }

      expect(outcome.value).not.toBe('abc');
      expect(typeof outcome.value).toBe('string');
      expect(outcome.value!.length).toBeGreaterThanOrEqual(32);
    });
  });

  it('keeps an accepted env-derived approval secret marked as env while enforcing minimum length', () => {
    withTempDir((dir) => {
      const outcome = readApprovalSecret('abc', dir);

      if (!outcome.ok) {
        expect(outcome.error).toBeInstanceOf(Error);
        return;
      }

      expect(outcome.source).toBe('env');
      expect(outcome.value!.length).toBeGreaterThanOrEqual(32);
    });
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/approval-secret.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/approval-secret.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/approval-secret.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

