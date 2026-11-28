import { describe, expect, it } from 'vitest';
import { rowsToUpstreamMessages } from '../src/services/agent/context-manager.service.js';

type Row = Parameters<typeof rowsToUpstreamMessages>[0][number];
const base = { session_id: 's', created_at: 1, seq: 1 } as unknown as Row;

describe('A-3.2 上下文/调用解析层判据（督导兜底裁决，A/B 因 429 缺席）', () => {
  // ===== C-2：畸形 tool_calls_json 不得使 buildView 崩溃 =====
  it('A32-C-2: assistant 行 tool_calls_json 畸形时降级为空而非抛错', () => {
    let out: unknown;
    let threw = false;
    try {
      out = rowsToUpstreamMessages([{ ...base, role: 'assistant', content: '', tool_calls_json: '{bad json' } as Row]);
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
    expect(out).toBeDefined();
    const msg = (out as Array<Record<string, unknown>>)[0];
    expect(msg.role).toBe('assistant');
    expect(msg.tool_calls).toBeUndefined(); // 畸形片段被丢弃
  });

  // ===== C-1 裁决：既有测试明确要求「空 tool_call_id 保持省略」，撤回补占位 id 的改法 =====
  it('A32-C-1: tool 行空 tool_call_id 保持省略（既有契约，上层负责过滤孤儿行）', () => {
    const out = rowsToUpstreamMessages([{ ...base, role: 'tool', content: 'orphan', tool_call_id: null } as Row]);
    const msg = out[0] as Record<string, unknown>;
    expect(msg.role).toBe('tool');
    expect(msg).not.toHaveProperty('tool_call_id');
  });

  // ===== 回归保护 =====
  it('回归: 正常 assistant+tool 配对不丢 tool_call_id', () => {
    const out = rowsToUpstreamMessages([
      { ...base, role: 'assistant', content: '', tool_calls_json: JSON.stringify([{ id: 'c1', type: 'function', function: { name: 't', arguments: '{}' } }]) } as Row,
      { ...base, role: 'tool', content: 'ok', tool_call_id: 'c1' } as Row,
    ]);
    expect(out).toHaveLength(2);
    expect((out[1] as Record<string, unknown>).tool_call_id).toBe('c1');
  });

  it('回归: user/system 消息原样透传', () => {
    const out = rowsToUpstreamMessages([
      { ...base, role: 'user', content: 'hi' } as Row,
      { ...base, role: 'system', content: 'sys' } as Row,
    ]);
    expect(out).toEqual([{ role: 'user', content: 'hi' }, { role: 'system', content: 'sys' }]);
  });
});
