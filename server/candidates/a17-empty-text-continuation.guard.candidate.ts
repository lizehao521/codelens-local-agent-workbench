/**
 * A-17 判据 · 高 reasoning 模型的「空正文截断」不应触发续写锚点循环
 *
 * 缺口现场（2026-12-03，thinkingmachines/inkling-2-small 首次接入）：
 * 该模型 reasoning_tokens 占比极高（实测 40 completion 中 35 是 reasoning）。
 * 当 reasoning 把预算烧光、正文恰为空 + finish_reason=length 时：
 *   A-16 的 shouldRetryTruncated 仍判需续写 → persistContinuation 落一条
 *   assistant(content='') 空锚点 + user 续写指令 → 下一轮模型读到空锚点、
 *   再次从头烧 reasoning → 循环至 max 次，产出恒为空，且每轮放大预算白烧 token。
 * A-16 修复覆盖"半截正文截断"，本判据覆盖其互补面"正文全空截断"。
 *
 * 红基线：当前 shouldRetryTruncated 对空正文返回 true → 本判据 FAIL。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  shouldRetryTruncated,
  isReasoningOnlyTruncation,
} from '../src/services/agent/output-continuation.js';

const CONT_PATH = new URL('../src/services/agent/output-continuation.ts', import.meta.url).pathname;
const LOOP_PATH = new URL('../src/services/agent/agent-loop.service.ts', import.meta.url).pathname;

const mkTurn = (o: { text?: string; reasoning?: string; finishReason?: string; toolCalls?: unknown[] }) => ({
  text: o.text ?? '',
  reasoning: o.reasoning ?? '',
  finishReason: (o.finishReason ?? 'length') as 'length',
  toolCalls: (o.toolCalls ?? []) as never[],
  usage: { promptTokens: 100, completionTokens: 5000 },
  warnings: [],
}) as never;

describe('A-17 · 空正文截断识别', () => {
  it('导出 isReasoningOnlyTruncation：正文空 + 有 reasoning + length => true', () => {
    expect(typeof isReasoningOnlyTruncation).toBe('function');
    expect(isReasoningOnlyTruncation(mkTurn({ text: '', reasoning: 'x'.repeat(100) }))).toBe(true);
  });
  it('正文非空（半截）不算 reasoning-only', () => {
    expect(isReasoningOnlyTruncation(mkTurn({ text: '半截正文', reasoning: 'x'.repeat(100) }))).toBe(false);
  });
  it('无 reasoning 的空正文（异常）不误判为 reasoning-only', () => {
    expect(isReasoningOnlyTruncation(mkTurn({ text: '', reasoning: '' }))).toBe(false);
  });
  it('非 length 终止不算', () => {
    expect(isReasoningOnlyTruncation(mkTurn({ text: '', reasoning: 'x', finishReason: 'stop' }))).toBe(false);
  });
});

describe('A-17 · 续写判定不得对空正文走锚点路径', () => {
  it('shouldRetryTruncated 对 reasoning-only 空正文返回 false（关键：当前返回 true = 红）', () => {
    expect(shouldRetryTruncated(mkTurn({ text: '', reasoning: 'x'.repeat(100) }), 0, 3)).toBe(false);
  });
  it('半截正文仍触发续写（A-16 行为不被破坏）', () => {
    expect(shouldRetryTruncated(mkTurn({ text: '半截正文', reasoning: '思考' }), 0, 3)).toBe(true);
  });
});

describe('A-17 · agent-loop 对 reasoning-only 空正文的独立分支', () => {
  it('agent-loop 引用 isReasoningOnlyTruncation 做独立分支', () => {
    const src = readFileSync(LOOP_PATH, 'utf8');
    expect(src).toMatch(/isReasoningOnlyTruncation/);
  });
  it('空正文分支不落续写锚点（没有 content=\'\' 的空 assistant）', () => {
    const src = readFileSync(LOOP_PATH, 'utf8');
    // 空正文分支应有独立诊断文案，明确"放大预算重跑、不续写"
    expect(src).toMatch(/空正文|无正文|reasoning.{0,8}(烧|占|耗尽)|不续写|不落锚点/);
  });
});
