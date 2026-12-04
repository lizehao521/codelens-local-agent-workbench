// Round 26（全栈·前端）：WarningToast 悬停暂停（注释承诺，实现未接线）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WarningToastContainer } from '../src/components/common/WarningToast';
import { useWarningStore } from '../src/stores/warningStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useWarningStore.setState({
    warnings: [{ id: 'w1', message: '上游响应较慢', variant: 'warning', timestamp: Date.now() }],
  } as never);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function toastEl(): HTMLElement | null {
  return container.querySelector('[role="alert"]');
}

describe('WarningToast 悬停暂停', () => {
  it('悬停期间不得自动消失（注释承诺「悬停暂停」）', async () => {
    await act(async () => {
      root.render(createElement(WarningToastContainer));
    });
    const el = toastEl();
    expect(el).not.toBeNull();

    await act(async () => {
      el!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      el!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    });
    await act(async () => {
      vi.advanceTimersByTime(6500);
    });
    expect(toastEl()).not.toBeNull();
  });
});