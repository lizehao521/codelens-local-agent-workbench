/**
 * D19：同会话并发的新请求会中止旧任务。旧流必须显示「被新请求取代」，
 * 不能误报成「用户中止」或网络错误。
 */

import { describe, expect, it } from 'vitest';
import { AbortRegistry } from '../src/services/agent/abort-registry.js';
import { RunCancellation, describeCancel } from '../src/services/agent/run-cancel.js';

describe('D19 取消归因', () => {
  it('新请求取代旧任务：reason=superseded，文案明确', () => {
    const registry = new AbortRegistry();
    const controller = registry.register('s1');
    const cancel = new RunCancellation().link(controller.signal, 'abort');

    expect(registry.abort('s1', 'superseded')).toBe(true);
    expect(cancel.reason).toBe('superseded');
    expect(describeCancel(cancel.reason)).toContain('被新的请求取代');

    registry.markDone('s1');
    registry.release('s1');
    cancel.dispose();
  });

  it('用户主动中止仍归因为 abort', () => {
    const registry = new AbortRegistry();
    const controller = registry.register('s2');
    const cancel = new RunCancellation().link(controller.signal, 'abort');
    registry.abort('s2');
    expect(cancel.reason).toBe('abort');
    expect(describeCancel(cancel.reason)).toBe('任务已被用户中止');
    registry.markDone('s2');
    registry.release('s2');
    cancel.dispose();
  });

  it('服务关闭优先级独立：shutdown 文案不被覆盖', () => {
    const cancel = new RunCancellation();
    const shutdown = new AbortController();
    cancel.link(shutdown.signal, 'shutdown');
    shutdown.abort('shutdown');
    expect(cancel.reason).toBe('shutdown');
    expect(describeCancel(cancel.reason)).toContain('服务正在关闭');
    cancel.dispose();
  });

  it('abortAndWait 可携带 superseded 原因，并等待旧任务收尾', async () => {
    const registry = new AbortRegistry();
    const controller = registry.register('s3');
    const cancel = new RunCancellation().link(controller.signal, 'abort');

    const waiting = registry.abortAndWait('s3', 1000, 'superseded');
    expect(cancel.reason).toBe('superseded');
    registry.markDone('s3');
    await expect(waiting).resolves.toBe(true);
    registry.release('s3');
    cancel.dispose();
  });
});
