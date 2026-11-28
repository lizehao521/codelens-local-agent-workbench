import { describe, expect, it, vi } from 'vitest';
import { ToolExecutor } from '../src/services/tools/executor.service.js';

/**
 * A-3.4 督导判据：ToolExecutor 执行体。
 *
 * A34-B-1（红基线）：任务级中止必须立刻结算。runHandler 里的 `aborted` Promise
 * 只在构造时检查 outerSignal.aborted，没有 addEventListener —— 中途 abort 时
 * 这条腿永远 pending。对不响应 ctx.signal 的 handler，只能等 timeoutMs 才返回，
 * 且 catch 里 message==='TOOL_TIMEOUT' 优先命中 → 判为 retryable timeout，
 * 于是已被用户中止的任务还会被自动重试一次。这是「停止」语义的真缺陷。
 *
 * 其余为回归保护，防止修复时破坏正常超时/中止/成功路径。
 */

function makeItem(handler: (...a: any[]) => Promise<any>, idempotent = false) {
  const toolCall: any = {
    id: 'tc1', session_id: 's1', message_id: null, call_id: 'c1',
    tool_name: 'test.tool', tool_wire_name: 'test.tool', display_name: 'test.tool',
    category: 'test', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: null,
    status: 'pending', error_kind: null, error_msg: null, result_ref: null,
    result_summary: null, truncated: 0, started_at: null, ended_at: null,
    duration_ms: 0, created_at: Date.now(),
  };
  const definition: any = { name: 'test.tool', idempotent, timeoutMs: 200, handler };
  return {
    toolCall, definition, args: {}, digest: 'd1',
    verdict: { approvalMode: 'none', risk: 'low', effect: null } as any,
    channel: 'native', iteration: 1,
  };
}

function makeExecutor() {
  const toolCalls: any = {
    markRunning: vi.fn(), markFinished: vi.fn(), listBySession: vi.fn(() => []),
  };
  const toolResults: any = { insert: vi.fn(() => ({ id: 'r1' })) };
  const approvals: any = { hasSessionGrant: vi.fn(() => false) };
  const sse: any = { emit: vi.fn() };
  const deps: any = {
    toolCalls, toolResults, approvals, sse,
    sandboxRoot: '/tmp', allowedDirs: [],
    canRetry: () => true, onRetryConsumed: vi.fn(),
  };
  return { executor: new ToolExecutor(deps), toolCalls, toolResults, sse };
}

describe('A-3.4 ToolExecutor 督导判据', () => {
  it('A34-B-1: 不响应 signal 的 handler 中途中止应立即结算为 TOOL_ABORTED，不退化成等超时/重试', async () => {
    const { executor } = makeExecutor();
    const item = makeItem(() => new Promise(() => { /* 永不 settle，且不监听 signal */ }));
    const ctl = new AbortController();
    const t0 = Date.now();
    setTimeout(() => ctl.abort(), 20);
    const outcomes = await executor.executeBatch([item], ctl.signal);
    const dt = Date.now() - t0;
    const o = outcomes.get('c1')!;
    expect(o, '必须回灌恰好一条 outcome').toBeDefined();
    expect(o.errorKind, '中止应判 internal(TOOL_ABORTED)，不是 timeout').toBe('internal');
    expect(dt, '中止应在远小于 timeoutMs(200) 内结算').toBeLessThan(120);
  });

  it('回归: 响应 signal 的 handler 中止后判 TOOL_ABORTED', async () => {
    const { executor } = makeExecutor();
    const item = makeItem((_args: any, ctx: any) => new Promise((_res, rej) => {
      ctx.signal.addEventListener('abort', () => rej(new Error('aborted')));
    }));
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 20);
    const outcomes = await executor.executeBatch([item], ctl.signal);
    expect(outcomes.get('c1')!.errorKind).toBe('internal');
  });

  it('回归: 未中止时的真实超时仍判 timeout', async () => {
    const { executor } = makeExecutor();
    const item = makeItem(() => new Promise(() => {}));
    const outcomes = await executor.executeBatch([item]);
    expect(outcomes.get('c1')!.errorKind).toBe('timeout');
  });

  it('回归: 成功路径落账 success 且回灌 observation', async () => {
    const { executor, toolCalls } = makeExecutor();
    const item = makeItem(async () => ({ ok: true, summary: 'done', data: { v: 1 } }));
    const outcomes = await executor.executeBatch([item]);
    const o = outcomes.get('c1')!;
    expect(o.status).toBe('success');
    expect(o.observation).toContain('done');
    expect(toolCalls.markFinished).toHaveBeenCalledWith('tc1', expect.objectContaining({ status: 'success' }));
  });
});
