// Round 27（全栈·前端·安全相关）：审批栏未知风险/模式枚举不得静默空白。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ToolApprovalBar } from '../src/components/agent/ToolApprovalBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function approval(overrides: Record<string, unknown> = {}) {
  return {
    approvalId: 'a1',
    callId: 'c1',
    token: 'tok',
    name: 'fs.write',
    displayName: '写文件',
    arguments: { path: 'a.txt' },
    risk: 'high',
    approvalMode: 'soft',
    reason: '越界写入需确认',
    expiresAt: Date.now() + 60_000,
    mismatchCount: 0,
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
});

async function render(item: ReturnType<typeof approval>): Promise<string> {
  await act(async () => {
    root.render(createElement(ToolApprovalBar, { approval: item }));
  });
  return container.textContent ?? '';
}

describe('ToolApprovalBar 未知枚举兜底', () => {
  it('已知风险与模式显示中文标签', async () => {
    const text = await render(approval());
    expect(text).toContain('高风险');
    expect(text).toContain('建议确认');
  });

  it('未知 risk / approvalMode 不得渲染空白标签（安全提示不可丢）', async () => {
    const text = await render(approval({ risk: 'critical', approvalMode: 'future_mode' }));
    expect(text).toContain('未知风险');
    expect(text).toContain('未知确认模式');
  });
});