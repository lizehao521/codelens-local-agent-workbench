/**
 * A-4.3 判据 2/2（A43-B-1）：recover() 必须能找回「不在最近 500 条」的会话恢复码。
 *
 * 真实 SessionRepository.list(limit, offset) 按 updated_at DESC 排序 + LIMIT/OFFSET。
 * 旧实现固定 list(500, 0)，会话超过 500 且目标会话 updated_at 较旧时永远匹配不到。
 * 这里用尊重 limit/offset 的 FakeSessions 复现真实仓储语义。
 */
import { describe, it, expect } from 'vitest';
import { RecoveryService, recoveryCodeHash, generateRecoveryCode } from '../src/services/recovery.service.js';
import type { SessionRow } from '../src/services/memory/session.repository.js';

function makeRow(id: string, updatedAt: number, codeHash: string | null = null): SessionRow {
  return {
    id, title: 't', provider: 'p', model: 'm', channel_mode: 'auto', degraded: 0,
    message_count: 0, total_tokens: 0, device_token_hash: null,
    recovery_code_hash: codeHash, recovery_code_used_at: null,
    recovery_failed_count: 0, recovery_locked_until: null, summary: null,
    created_at: 1, updated_at: updatedAt,
  };
}

/** 尊重真实仓储的 list(limit, offset) 契约：按 updated_at DESC 排序后切片。 */
class PagedSessions {
  private store = new Map<string, SessionRow>();
  seed(row: SessionRow) { this.store.set(row.id, row); }
  get(id: string) { return this.store.get(id); }
  setRecoveryCode(id: string, hash: string) { const s = this.store.get(id)!; s.recovery_code_hash = hash; }
  list(limit: number, offset: number) {
    const sorted = [...this.store.values()].sort((a, b) => b.updated_at - a.updated_at);
    return { items: sorted.slice(offset, offset + limit), total: sorted.length };
  }
  consumeRecoveryCode(id: string) {
    const s = this.store.get(id)!;
    if (s.recovery_code_used_at !== null) return false;
    s.recovery_code_used_at = Date.now();
    return true;
  }
  rebindDevice(id: string, hash: string) { this.store.get(id)!.device_token_hash = hash; }
  registerRecoveryFailure(id: string, lockedUntil: number | null) {
    const s = this.store.get(id)!; s.recovery_failed_count += 1; s.recovery_locked_until = lockedUntil;
  }
}

describe('A43-B-1: recover() 必须扫描全部带恢复码的会话，而非最近 500 条', () => {
  it('A43-B-1a: 第 600 条（较旧）会话的恢复码仍可找回', () => {
    const sessions = new PagedSessions();
    // 600 个较新的会话（updated_at 2..601），目标会话最旧（updated_at=1）
    for (let i = 2; i <= 601; i += 1) sessions.seed(makeRow(`sess-${i}`, i));
    const targetId = 'sess-old';
    const code = generateRecoveryCode();
    sessions.seed(makeRow(targetId, 1, recoveryCodeHash(code, targetId)));

    const svc = new RecoveryService(sessions as any);
    const out = svc.recover(code);
    expect(out.sessionId).toBe(targetId);
  });

  it('回归: 唯一会话的恢复码正常找回', () => {
    const sessions = new PagedSessions();
    const code = generateRecoveryCode();
    sessions.seed(makeRow('s1', 1, recoveryCodeHash(code, 's1')));
    const svc = new RecoveryService(sessions as any);
    expect(svc.recover(code).sessionId).toBe('s1');
  });

  it('回归: 错误恢复码仍被拒绝', () => {
    const sessions = new PagedSessions();
    sessions.seed(makeRow('s1', 1, recoveryCodeHash(generateRecoveryCode(), 's1')));
    const svc = new RecoveryService(sessions as any);
    expect(() => svc.recover('ZZZZZZZZ')).toThrow();
  });
});
