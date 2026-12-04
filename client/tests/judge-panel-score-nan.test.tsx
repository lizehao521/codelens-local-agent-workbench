// Round 32（全栈·前端）：判决面板得分展示不得泄漏 NaN（score 缺省防御）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { JudgePanelModal } from '../src/components/agent/JudgePanelModal';

vi.mock('../src/services/api', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getJudgeRuns: vi.fn(),
    getJudgeSelfCheck: vi.fn(),
    getJudgeEffectiveness: vi.fn(),
  };
});

import { getJudgeRuns, getJudgeSelfCheck, getJudgeEffectiveness } from '../src/services/api';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.mocked(getJudgeRuns as unknown as () => Promise<unknown>).mockResolvedValue([
    {
      id: 1,
      verdict: 'pass',
      score: undefined,
      coverage: 0.9,
      executed: 9,
      total: 10,
      towerCoverage: 0.8,
      degraded: false,
      reasons: [],
      unavailableLayers: [],
      createdAt: 1_900_000_000_000,
    },
  ]);
  vi.mocked(getJudgeSelfCheck as unknown as () => Promise<unknown>).mockResolvedValue({
    canary: null,
    layers: [],
    coverageThreshold: 0.6,
    status: 'ok',
  });
  vi.mocked(getJudgeEffectiveness as unknown as () => Promise<unknown>).mockResolvedValue([]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('JudgePanelModal 得分展示防御', () => {
  it('score 缺省时不得渲染 NaN 得分', async () => {
    await act(async () => {
      root.render(createElement(JudgePanelModal, { open: true, onClose: () => {} }));
    });
    const text = container.textContent ?? '';
    expect(text).not.toContain('NaN');
  });
});