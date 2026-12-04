// R40 判据：Toast 未知 variant 查表兜底
// 缺陷：line 25 `const { icon: Icon, className } = VARIANT_CONFIG[toast.variant]` 无兜底。
//       VARIANT_CONFIG 是 Record<ToastVariant, {icon,className}>（info/success/error）。
//       toast.variant 运行时未知值（脏数据/错误 pushToast 调用）→ VARIANT_CONFIG[unknown] = undefined
//       → 解构 `const { icon } = undefined` 抛 TypeError 崩整个 Toast 列表。
// 修复方向：VARIANT_CONFIG[toast.variant] ?? VARIANT_CONFIG.info 兜底。
// 反向断言：基线（未修复）渲染崩溃 → 文本不含消息；修复后渲染成功 → 含消息。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ToastContainer } from '../src/components/common/Toast';
import { useUiStore } from '../src/stores/uiStore';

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

describe('Toast —— 未知 variant 查表兜底（R40）', () => {
  it('toast.variant 未知时不崩溃（脏数据守卫）', () => {
    useUiStore.setState({
      toasts: [{ id: 't1', message: '测试消息', variant: 'unknown-variant' as never }],
    });
    act(() => {
      root.render(createElement(ToastContainer));
    });
    // 渲染成功才含消息；基线解构崩溃时为空/未完成 → 断言红
    expect(container.textContent ?? '').toContain('测试消息');
  });
});