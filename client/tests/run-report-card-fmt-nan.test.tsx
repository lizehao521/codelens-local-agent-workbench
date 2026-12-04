// Round 29（全栈·前端）：RunReportCard 的 fmt 对非有限 token 数不得泄漏 NaN/Infinity。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RunReportCard } from '../src/components/agent/RunReportCard';
import { useRunStore } from '../src/stores/runStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function report(overrides: Record<string, unknown> = {}) {
  return {
    outcome: 'completed',
    statusCode: 200,
    runId: 'run-1',
    summary: '完成',
    reason: null,
    notDone: [],
    triggers: [],
    fileChangeCount: 0,
    approvalCount: 0,
    promptTokens: 1000,
    completionTokens: 500,
    reviewPromptTokens: 0,
    reviewCompletionTokens: 0,
    ...overrides,
  } as never;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useRunStore.setState({ report: null } as never);
});

async function render(item: ReturnType<typeof report>): Promise<string> {
  act(() => {
    useRunStore.setState({ report: item } as never);
  });
  await act(async () => {
    root.render(createElement(RunReportCard));
  });
  return container.textContent ?? '';
}

describe('RunReportCard token 格式化防御', () => {
  it('正常 token 数按 k 缩写', async () => {
    const text = await render(report());
    expect(text).toContain('1.5k tokens');
  });

  it('NaN / Infinity token 数不得泄漏 NaN 或 Infinity 字面', async () => {
    const text = await render(report({ promptTokens: Number.NaN, completionTokens: Number.POSITIVE_INFINITY }));
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('Infinity');
    expect(text).toContain('tokens');
  });
});