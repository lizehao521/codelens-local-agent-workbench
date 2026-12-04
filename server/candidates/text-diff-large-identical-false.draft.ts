import { describe, expect, it } from 'vitest';
import { textDiffTool } from '../src/tools/builtin/text-diff.tool.js';

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

function makeIdenticalText(lines: number): string {
  return Array.from({ length: lines }, (_, i) => `line ${i}`).join('\n');
}

describe('text-diff large identical self comparison', () => {
  it('3000 行完全相同的大文本应判一致且新增删除均为零', async () => {
    const text = makeIdenticalText(3000);
    const r = await textDiffTool.handler!({ left: text, right: text }, ctx);

    expect(r.ok).toBe(true);
    const data = r.data as Record<string, unknown>;
    expect(data.identical).toBe(true);
    expect(data.additions).toBe(0);
    expect(data.deletions).toBe(0);
  });

  it('5000 行完全相同的大文本应判一致且不产生全删全增', async () => {
    const text = makeIdenticalText(5000);
    const r = await textDiffTool.handler!({ left: text, right: text, contextLines: 3 }, ctx);

    expect(r.ok).toBe(true);
    const data = r.data as Record<string, unknown>;
    expect(data.identical).toBe(true);
    expect(data.additions).toBe(0);
    expect(data.deletions).toBe(0);
  });

  it('最大上下文行数下相同大文本仍应判一致', async () => {
    const text = makeIdenticalText(3000);
    const r = await textDiffTool.handler!({ left: text, right: text, contextLines: 10 }, ctx);

    expect(r.ok).toBe(true);
    const data = r.data as Record<string, unknown>;
    expect(data.identical).toBe(true);
    expect(data.additions).toBe(0);
    expect(data.deletions).toBe(0);
  });
});
