/**
 * 会话设备归属校验（AUDIT-018 口径的共享实现）。
 *
 * 原先 sessions / artifacts / plan 各自复制了一份 `assertOwned`；D6/D21 需要把
 * 同一套规则扩到 runs / traces / checkpoints，再复制三份会让「空哈希是否放行」
 * 这类策略在 D22 收紧时漏改。这里收敛为纯函数，调用方只传会话仓储与请求。
 */

import type { Request } from 'express';
import { AppError } from '../../utils/errors.js';
import { sha256Hex } from '../../utils/hash.js';
import type { SessionRepository, SessionRow } from './session.repository.js';

/** 请求头 `X-Device-Token` 的哈希；缺失/空白返回 null。 */
export function deviceTokenHashOf(req: Request): string | null {
  // 单测里的 mock req 可能没有 header()；安全地退回「无令牌」。
  const raw = typeof req.header === 'function' ? req.header('X-Device-Token') : undefined;
  const token = raw?.trim();
  return token ? sha256Hex(token) : null;
}

/**
 * 会话存在且属于当前设备。
 *
 * - 会话不存在 → 403（fail-closed）：孤儿 run/轨迹不应成为可枚举的越权数据面。
 * - 历史空哈希（早于设备绑定机制）→ 403：自 D22 起不再匿名放行，
 *   必须先用恢复码走 `POST /api/v1/sessions/recover` 认领（recover 会重绑设备令牌）。
 * - 设备令牌不匹配 → 403。
 */
export function assertSessionOwned(session: SessionRow | undefined, req: Request): SessionRow {
  if (!session) {
    throw new AppError('SESSION_ACCESS_DENIED', '无权访问该会话', 403);
  }
  if (!session.device_token_hash) {
    throw new AppError(
      'SESSION_ACCESS_DENIED',
      '该会话尚未绑定设备令牌，请使用恢复码认领后再访问',
      403,
    );
  }
  if (deviceTokenHashOf(req) !== session.device_token_hash) {
    throw new AppError('SESSION_ACCESS_DENIED', '无权访问该会话', 403);
  }
  return session;
}

/**
 * 当前设备名下的会话 id 集合。
 * 无设备令牌 = 空集：列表/枚举面必须 fail-closed，不能靠调用方自觉过滤。
 */
export function ownedSessionIds(sessions: SessionRepository, req: Request): Set<string> {
  const hash = deviceTokenHashOf(req);
  return new Set(hash ? sessions.listIdsByDeviceTokenHash(hash) : []);
}
