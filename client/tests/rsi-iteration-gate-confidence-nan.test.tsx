// R34 判据：RsiIterationGate 置信度 NaN 守卫
// 缺陷：rec.result.confidence.toFixed(2) 无守卫；confidence=NaN → "NaN" 显示；undefined → TypeError 崩溃。
// 修复方向：Number.isFinite 守卫 → 缺省 "—"。
// 反向断言：基线（未修复）渲染文本含 NaN → 本判据红；修复后不含 → 绿。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { RsiIterationGate } from '../src/components/agent/RsiIterationGate';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

// getRsiIterations 直接 (await res.json()) as RsiIterationList，无字段转换。
// 后端返回即前端结构：items[].result.confidence 原样。
const LIST_WITH_NAN_CONFIDENCE = {
  session: { id: 's1', title: '测试会话', provider: 'custom', model: 'm', created_at: 1 },
  model: 'm',
  serverTime: '2026-12-04T00:00:00',
  summary: { total: 1, byDecision: { continue: 1 }, attention: 0 },
  items: [
    {
      id: 'r1',
      task: 'tsc-diagnostic-carry-head-drop',
      domain: 'Act',
      verdict: 'pass',
      at: '2026-12-04T00:00:00',
      version: '2.68.0',
      result: {
        decision: 'continue',
        headline: '达标继续',
        confidence: NaN,
        rollbackReasons: [],
        criteria: [{ id: 'c1', name: '判据1', threshold: '100', actual: '100', status: 'pass' }],
      },
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(RsiIterationGate));
  });
  // 等 load() 的 getRsiIterations fetch + then 链跑完
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('RsiIterationGate —— 置信度 NaN 守卫（R34）', () => {
  it('result.confidence=NaN 时不显示 NaN（脏数据守卫）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(LIST_WITH_NAN_CONFIDENCE)));
    await render();
    // 展开第一条记录的判据表格（confidence 行在展开后才渲染）
    const expandBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '判据',
    );
    expect(expandBtn).toBeTruthy();
    await act(async () => {
      expandBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const text = container.textContent ?? '';
    expect(text).not.toContain('NaN');
  });
});