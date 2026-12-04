// R38 判据：TopBar THEME_META 未知 theme 查表兜底
// 缺陷：line 32 `THEME_META[theme].icon` 与 line 68 `THEME_META[theme].label` 无兜底。
//       theme 运行时未知值（脏 localStorage/旧版本数据）→ THEME_META[unknown] = undefined → undefined.icon 崩溃整个顶栏。
// 修复方向：THEME_META[theme] ?? THEME_META.system 兜底。
// 反向断言：基线（未修复）渲染崩溃 → 文本不含品牌名；修复后渲染成功 → 含品牌名。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { TopBar } from '../src/components/layout/TopBar';
import { useSettingsStore } from '../src/stores/settingsStore';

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

describe('TopBar —— 未知 theme 查表兜底（R38）', () => {
  it('settings.theme 为未知值时主题图标/标签不崩溃（脏数据守卫）', () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, theme: 'invalid-theme' as never },
    });
    act(() => {
      root.render(createElement(TopBar));
    });
    // 渲染成功才含品牌名；基线崩溃时为空/未完成 → 断言红
    expect(container.textContent ?? '').toContain('CodeLens');
  });
});