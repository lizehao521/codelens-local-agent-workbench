/**
 * context-compaction-retry 判据：压缩摘要失败后带缺失段反馈重试一次，双失败仍 fail-closed。
 *
 * 契约（来自候选草案，不得放宽）：
 * 1. buildCompactionPrompt 接收 missing 参数，并把缺失段写进重试提示；
 * 2. compact() 首次摘要缺段时带 missing 重试一次；
 * 3. 双失败时 fail-closed（compacted=false、compactionFailed 非空，不抛异常、不静默截断）；
 * 4. 重试次数不超过 1（summarize 最多调用 2 次）；
 * 5. 现有 context-manager / fidelity-checker 用例在全量回归中保持全绿。
 *
 * 反向断言（红线，不得删减）：
 * - 双失败必须 fail-closed，且不得写入 summary 锚点；
 * - 摘要生成抛错时也不得把异常抛进主循环；
 * - 重试是"最多一次"，不是无限重试。
 */
import { describe, expect, it, vi } from 'vitest';
import { ContextManager } from '../../src/services/agent/context-manager.service.js';
import { buildCompactionPrompt, SUMMARY_SECTIONS } from '../../src/services/agent/fidelity-checker.js';
import type { MessageRow } from '../../src/services/memory/message.repository.js';

/** 九段齐全的合法摘要。 */
const FULL_SUMMARY = SUMMARY_SECTIONS.map((section) => `${section}：内容完整`).join('\n');

function makeRows(count: number): MessageRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    session_id: 's',
    seq: i + 1,
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: i % 2 === 0 ? `用户第${i}条消息，内容甲乙丙丁` : `助手第${i}条回复，内容戊己庚辛`,
    segments_json: null,
    reasoning_content: null,
    tool_calls_json: null,
    tool_call_id: null,
    finish_reason: null,
    usage_json: null,
    tokens: 0,
    is_summary: 0,
    created_at: Date.now(),
  }));
}

function makeManager(summarize: (...args: string[]) => Promise<string>, rows: MessageRow[]) {
  const insertAt = vi.fn();
  const emit = vi.fn();
  const manager = new ContextManager({
    messages: { listBySession: () => rows, insertAt } as never,
    resolveContextWindow: () => 100,
    sse: { emit } as never,
    summarize,
  });
  return { manager, insertAt, emit };
}

describe('context-compaction-retry：失败重试一次 + 双失败 fail-closed', () => {
  it('buildCompactionPrompt 接收 missing 并把缺失段写进重试提示', () => {
    const prompt = buildCompactionPrompt(['任务目标', '未解决问题']);
    expect(prompt).toContain('任务目标');
    expect(prompt).toContain('未解决问题');
    expect(prompt).toContain('缺失');
  });

  it('首次摘要缺段 → 带 missing 重试一次 → 成功（summarize 恰好 2 次）', async () => {
    const rows = makeRows(30);
    const summarize = vi.fn()
      .mockResolvedValueOnce('任务目标：只有这一段')
      .mockResolvedValueOnce(FULL_SUMMARY);
    const { manager, insertAt } = makeManager(summarize as never, rows);
    const view = await manager.buildView('s', 'p', 'm', '系统提示');
    expect(view.compacted).toBe(true);
    expect(summarize).toHaveBeenCalledTimes(2);
    const secondSystemPrompt = String(summarize.mock.calls[1]![1]);
    expect(secondSystemPrompt).toContain('缺失段落');
    expect(insertAt).toHaveBeenCalledTimes(1);
  });

  it('双失败 fail-closed：不抛异常、compacted=false、compactionFailed 非空、重试不超过一次', async () => {
    const rows = makeRows(30);
    const summarize = vi.fn().mockResolvedValue('任务目标：永远只有这一段');
    const { manager, insertAt } = makeManager(summarize as never, rows);
    const view = await manager.buildView('s', 'p', 'm', '系统提示');
    expect(view.compacted).toBe(false);
    expect(view.compactionFailed!.length).toBeGreaterThan(0);
    expect(summarize).toHaveBeenCalledTimes(2);
    expect(insertAt).not.toHaveBeenCalled();
  });

  it('摘要生成抛错时 fail-closed，不把异常抛进主循环', async () => {
    const rows = makeRows(30);
    const summarize = vi.fn().mockRejectedValue(new Error('upstream down'));
    const { manager } = makeManager(summarize as never, rows);
    const view = await manager.buildView('s', 'p', 'm', '系统提示');
    expect(view.compacted).toBe(false);
    expect(view.compactionFailed).toContain('摘要生成失败');
    expect(summarize).toHaveBeenCalledTimes(1);
  });
});