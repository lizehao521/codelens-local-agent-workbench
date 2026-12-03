/**
 * D32：SSE 写路径背压。慢读客户端（res.write 持续返回 false）不能让待发送字节
 * 无界增长；超过阈值必须中止并把原因告诉客户端。
 */

import { describe, expect, it } from 'vitest';
import { SseWriter } from '../src/services/agent/sse-writer.js';

function fakeRes(writeResult: boolean) {
  const writes: string[] = [];
  const listeners = new Map<string, () => void>();
  let ended = false;
  const res = {
    writableEnded: false,
    destroyed: false,
    status() {
      return this;
    },
    set() {
      return this;
    },
    write(chunk: string) {
      writes.push(chunk);
      return writeResult;
    },
    end() {
      ended = true;
      this.writableEnded = true;
    },
    on(event: string, cb: () => void) {
      listeners.set(event, cb);
      return this;
    },
    off(event: string) {
      listeners.delete(event);
      return this;
    },
  };
  return { res, writes, isEnded: () => ended, drain: () => listeners.get('drain')?.() };
}

describe('D32 SSE 背压', () => {
  it('正常写入（write=true）不触发中止', () => {
    const { res, isEnded } = fakeRes(true);
    const writer = new SseWriter(res as never, { maxPendingBytes: 100, onOverflow: () => undefined });
    for (let i = 0; i < 100; i += 1) writer.emit('delta', { text: 'x'.repeat(60) });
    expect(isEnded()).toBe(false);
    writer.close();
    expect(isEnded()).toBe(true);
  });

  it('慢读导致待发送超限：中止、发 error 帧、且不再堆积后续写入', () => {
    const { res, writes, isEnded } = fakeRes(false);
    let overflowedAt = 0;
    const writer = new SseWriter(res as never, {
      maxPendingBytes: 100,
      onOverflow: (bytes) => {
        overflowedAt = bytes;
      },
    });
    for (let i = 0; i < 20; i += 1) writer.emit('delta', { text: 'x'.repeat(60) });

    expect(overflowedAt).toBeGreaterThan(100);
    expect(isEnded()).toBe(true);
    expect(writes.some((w) => w.includes('SSE_BACKPRESSURE'))).toBe(true);
    // 中止后 closed，后续 emit 直接丢弃，不继续堆积。
    const before = writes.length;
    writer.emit('delta', { text: 'after-close' });
    expect(writes.length).toBe(before);
  });

  it('drain 会清零待发送计数，正常慢读不会误杀', () => {
    const { res, isEnded, drain } = fakeRes(false);
    let overflowed = false;
    const writer = new SseWriter(res as never, {
      maxPendingBytes: 100,
      onOverflow: () => {
        overflowed = true;
      },
    });
    writer.emit('delta', { text: 'x'.repeat(60) });
    drain();
    writer.emit('delta', { text: 'x'.repeat(60) });
    expect(overflowed).toBe(false);
    expect(isEnded()).toBe(false);
    writer.close();
  });
});
