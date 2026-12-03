/**
 * C1 声明：Judge 维——调度器终态判定必须在进程正常退出时仍判出 infra / failed，
 * 防止 scheduler_runs 以 exit code 假绿。本文件是该纯函数的自证判据。
 */
import { describe, expect, it } from 'vitest';
import { judgeLoopOutput } from './scheduler-verdict.js';

describe('scheduler-verdict · 真实终态判定', () => {
  it('上游预检失败不是 ok', () => {
    const out = '▶ 自动迭代启动\n⛔ LLM 上游预检未通过：https://x\n已停机：不派单、不消耗尝试次数';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(false);
    expect(v.kind).toBe('infra');
  });

  it('ECONNREFUSED / FATAL 不是 ok', () => {
    const out = '派单失败\nFATAL: connect ECONNREFUSED 127.0.0.1:8099';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(false);
    expect(v.kind).toBe('infra');
  });

  it('墙钟用尽 / 环境连续失败停机不是 ok', () => {
    expect(judgeLoopOutput('⏱ 墙钟预算用尽，停止派单。').kind).toBe('halted');
    expect(judgeLoopOutput('⛔ 环境问题连续 3 次未修复，停机').kind).toBe('halted');
    expect(judgeLoopOutput('⛔ 资源天花板低于任务规模，停机等人工调预算。').kind).toBe('halted');
  });

  it('汇总里的失败题不是 ok', () => {
    const out = '════ 汇总 ════\n  ✗ task-a｜failed｜尝试 3 次\n  ✗ task-b｜baseline_failed｜尝试 0 次';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(false);
    expect(v.kind).toBe('failed');
  });

  it('成功题是 ok', () => {
    const out = '════ 汇总 ════\n  ✔ task-a｜upgraded｜尝试 1 次｜版本 2.39.0';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(true);
    expect(v.kind).toBe('progress');
  });

  it('auto-adopt 有采纳是 ok', () => {
    expect(judgeLoopOutput('...\nADOPTED=2\n').ok).toBe(true);
    expect(judgeLoopOutput('...\nADOPTED=0\n').ok).toBe(false);
  });

  it('无待办题是 ok（正常空转）', () => {
    const out = '  待办 0 题：(无)\n\n没有待办题目。\n（题源仍需人工补）';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(true);
    expect(v.kind).toBe('no-pending');
  });

  it('混合成功与失败按失败处理（不假绿）', () => {
    const out = '════ 汇总 ════\n  ✔ task-a｜upgraded｜尝试 1 次\n  ✗ task-b｜failed｜尝试 3 次';
    const v = judgeLoopOutput(out);
    expect(v.ok).toBe(false);
    expect(v.kind).toBe('failed');
  });

  it('空输出不是 ok', () => {
    expect(judgeLoopOutput('')).toEqual({ ok: false, kind: 'unknown', detail: '空输出' });
    expect(judgeLoopOutput('▶ 自动迭代启动\n（无终态标记）').ok).toBe(false);
  });
});