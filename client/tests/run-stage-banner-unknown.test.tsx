// Round 25（全栈·前端）：未知运行阶段不得静默渲染空文案。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RunStageBanner } from '../src/components/agent/RunStageBanner';
import { useRunStore } from '../src/stores/runStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useRunStore.setState({ streaming: false, stage: undefined, acceptedAt: undefined });
});

function statusText(): string {
  const el = container.querySelector('[role="status"]');
  return el?.textContent ?? '';
}

describe('RunStageBanner 未知阶段兜底', () => {
  it('已知阶段显示对应中文文案', async () => {
    act(() => {
      useRunStore.setState({
        streaming: true,
        stage: { stage: 'reasoning' } as never,
        acceptedAt: Date.now(),
      });
    });
    await act(async () => {
      root.render(createElement(RunStageBanner, { onAbort: () => {} }));
    });
    expect(statusText()).toContain('模型正在思考');
  });

  it('未知阶段不得渲染空白文案（需兜底）', async () => {
    act(() => {
      useRunStore.setState({
        streaming: true,
        stage: { stage: 'future_phase' } as never,
        acceptedAt: Date.now(),
      });
    });
    await act(async () => {
      root.render(createElement(RunStageBanner, { onAbort: () => {} }));
    });
    expect(statusText().trim().length).toBeGreaterThan(0);
  });
});