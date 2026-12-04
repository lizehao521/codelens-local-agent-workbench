// R37 判据：ResumeConflictCard expectedSha256 缺失守卫
// 缺陷：line 57 `item.expectedSha256.slice(0, 8)` 无守卫；expectedSha256 类型 string，
//       运行时 undefined（脏数据/旧数据）→ TypeError 崩整个卡片。与 `actualSha256 ?? '缺失'` 不对称。
// 修复方向：expectedSha256 加 ?? 兜底（与 actualSha256 对称）。
// 反向断言：基线（未修复）渲染崩溃 → 文本不含 path；修复后渲染成功 → 含 path。

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ResumeConflictCard } from '../src/components/agent/ResumeConflictCard';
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
});

describe('ResumeConflictCard —— expectedSha256 缺失守卫（R37）', () => {
  it('expectedSha256=undefined 时不崩溃（脏数据守卫）', () => {
    useRunStore.setState({
      resumeConflict: {
        runId: 'r1',
        conflicts: [
          { path: 'a.txt', expectedSha256: undefined, actualSha256: null, step: null, checkpointId: 'c1' },
        ],
      },
    } as never);
    act(() => {
      root.render(createElement(ResumeConflictCard));
    });
    // 渲染成功才含 path；基线崩溃时为空/未完成 → 断言红
    expect(container.textContent ?? '').toContain('a.txt');
  });
});