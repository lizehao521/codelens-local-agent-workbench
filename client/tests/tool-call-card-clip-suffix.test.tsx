// Round 31（全栈·前端）：工具卡 —— 截断摘要乱码 + 未知 status 不得崩溃。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ToolCallCard } from '../src/components/agent/ToolCallCard';
import { useToolCallStore } from '../src/stores/toolCallStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function call(overrides: Record<string, unknown> = {}) {
  return {
    callId: 'c1',
    name: 'fs.read',
    category: 'fs',
    source: 'builtin',
    risk: 'low',
    approvalMode: 'soft',
    arguments: { path: 'x'.repeat(80) },
    status: 'success',
    iteration: 1,
    resultText: 'ok',
    resultKind: 'text',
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
  useToolCallStore.setState({ byId: {} } as never);
});

async function render(item: ReturnType<typeof call>): Promise<string> {
  act(() => {
    useToolCallStore.setState({ byId: { c1: item } } as never);
  });
  await act(async () => {
    root.render(createElement(ToolCallCard, { callId: 'c1' }));
  });
  return container.textContent ?? '';
}

describe('ToolCallCard 防御', () => {
  it('超长参数摘要截断后缀使用省略号而不是乱码字符', async () => {
    const text = await render(call());
    expect(text).not.toContain('бн');
    expect(text).toContain('…');
  });

  it('未知 status 不得导致工具卡崩溃（需状态兜底）', async () => {
    const text = await render(call({ status: 'future_status' }));
    expect(text.length).toBeGreaterThan(0);
  });
});