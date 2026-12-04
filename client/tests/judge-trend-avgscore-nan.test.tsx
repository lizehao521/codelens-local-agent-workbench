// R36 判据：JudgeTrendView 平均分 NaN 守卫
// 缺陷：line 102 `totals.avgScore === null ? '—' : totals.avgScore.toFixed(2)`；只拦 null 不拦 NaN
//       （avgScore 类型 number | null，NaN 是 number，脏数据可达）→ "NaN"；undefined → TypeError 崩溃。
// 修复方向：Number.isFinite 守卫 → "—"。
// 反向断言：基线（未修复）渲染文本含 NaN → 本判据红；修复后不含 → 绿。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { JudgeTrendView } from '../src/components/agent/JudgeTrendView';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

// JudgeStats 结构见 api-judge.ts:329；buckets 非空以确保 points 非空、进入 Stat 区渲染 avgScore。
function statsWith(avgScore: number): unknown {
  return {
    window: { from: 0, to: 7 * 86400000, bucketMs: 86400000, days: 7 },
    buckets: [
      { t: 86400000, runs: 3, rules: 2, deep: 1, pass: 2, fail: 1, inconclusive: 0, avgScore, avgCoverage: 0.9, promptTokens: 100, completionTokens: 50 },
      { t: 2 * 86400000, runs: 2, rules: 1, deep: 1, pass: 1, fail: 1, inconclusive: 0, avgScore, avgCoverage: 0.8, promptTokens: 80, completionTokens: 40 },
    ],
    totals: { runs: 5, pass: 3, fail: 2, inconclusive: 0, avgScore, avgCoverage: 0.85, promptTokens: 180, completionTokens: 90 },
    rowsWithoutSnapshot: 0,
  };
}

let container: HTMLDivElement;
let root: Root;

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(JudgeTrendView));
  });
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

describe('JudgeTrendView —— 平均分 NaN 守卫（R36）', () => {
  it('totals.avgScore=NaN 时不显示 NaN（脏数据守卫）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(statsWith(NaN))));
    await render();
    const text = container.textContent ?? '';
    expect(text).not.toContain('NaN');
  });
});