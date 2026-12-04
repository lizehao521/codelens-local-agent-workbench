// Round 23（全栈·前端）：Modal 关闭后焦点应归还触发元素（WAI-ARIA dialog 模式）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Modal } from '../src/components/common/Modal';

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
});

describe('Modal 焦点恢复（a11y）', () => {
  it('关闭后焦点回到打开前的触发元素，而不是落到 body', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = '打开弹层';
    document.body.appendChild(trigger);
    trigger.focus();

    const renderModal = (open: boolean) =>
      createElement(
        'div',
        null,
        createElement(Modal, {
          open,
          onClose: () => {},
          title: '测试弹层',
          children: createElement('button', { type: 'button' }, '内容按钮'),
        }),
      );

    await act(async () => {
      root.render(renderModal(false));
    });
    await act(async () => {
      root.render(renderModal(true));
    });
    // 让打开时的聚焦 timer 真正执行；前置断言证明焦点确实进入了面板（否则本测试无意义）。
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.contains(document.activeElement)).toBe(true);

    await act(async () => {
      root.render(renderModal(false));
    });

    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});