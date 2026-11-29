/**
 * A-6 判据 1/2（D-04）：rate-limit 目录锁的 finally 必须只删除"自己持有"的锁。
 *
 * 缺陷：withLock 的 finally 无条件 rmSync(lock)。若持锁者停顿 > STALE_MS(15s)，
 * 另一调用方判定 STALE 抢断、删锁并重建新锁（写入新 owner）；原持锁者恢复后
 * finally 无条件删掉抢断者新建的锁 → 互斥失效（第三个调用方可趁虚而入）。
 *
 * 修复应暴露纯函数 shouldReleaseLock(ownerToken, currentOwner): boolean —— 只有
 * 当前锁的 owner 与自己的 token 一致时才允许删除。红基线阶段该函数不存在 → 本判据 FAIL。
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error 红基线：修复后才会导出该函数
import { shouldReleaseLock } from '../src/providers/rate-limit.js';

describe('D-04 rate-limit 锁 owner 判定（finally 只删自己的锁）', () => {
  it('owner 匹配 → 允许释放', () => {
    expect(shouldReleaseLock('1234-abc', '1234-abc')).toBe(true);
  });

  it('owner 不匹配（锁已被抢断者重建）→ 拒绝释放', () => {
    expect(shouldReleaseLock('1234-abc', '5678-def')).toBe(false);
  });

  it('读不到 owner（锁文件损坏/被清）→ 拒绝释放，避免误删他人锁', () => {
    expect(shouldReleaseLock('1234-abc', undefined)).toBe(false);
    expect(shouldReleaseLock('1234-abc', '')).toBe(false);
  });

  it('自己 token 为空 → 一律拒绝释放', () => {
    expect(shouldReleaseLock('', '1234-abc')).toBe(false);
    expect(shouldReleaseLock(undefined as unknown as string, '1234-abc')).toBe(false);
  });
});
