// P3：PolicyVersionsModal 细判列渲染 —— heldout 徽标/分差/原因可见（观测面真渲染）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PolicyVersionsModal } from '../src/components/agent/PolicyVersionsModal';

vi.mock('../src/services/api', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPolicyVersions: vi.fn(),
    rollbackPolicy: vi.fn(),
  };
});

import { getPolicyVersions } from '../src/services/api';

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
  vi.clearAllMocks();
});

describe('P3 细判列渲染', () => {
  it('reject 版本显示「评估未过（已回滚）」+ 分差 + 原因', async () => {
    vi.mocked(getPolicyVersions as unknown as () => Promise<unknown>).mockResolvedValue({
      versions: [{
        version: 3, parentVersion: 2, sourceJudgment: 'judge:run:7:x', createdAt: 1,
        current: true, lessonCount: 1,
        diff: { added: [], removed: [], thresholdChanges: [] },
        heldout: { verdict: 'reject', reason: 'CRITICAL_REGRESSION:tool.success_rate', scoreDelta: -0.6 },
      }],
      currentVersion: 3, total: 1,
    });
    await act(async () => {
      root.render(createElement(PolicyVersionsModal, { open: true, onClose: () => {} }));
    });
    expect(container.textContent).toContain('评估未过（已回滚）');
    expect(container.textContent).toContain('CRITICAL_REGRESSION:tool.success_rate');
    expect(container.textContent).toContain('-0.60');
  });

  it('无 heldout 记录的版本不渲染细判行（缺省兼容）', async () => {
    vi.mocked(getPolicyVersions as unknown as () => Promise<unknown>).mockResolvedValue({
      versions: [{
        version: 2, parentVersion: 1, sourceJudgment: 'judge:run:6:x', createdAt: 1,
        current: true, lessonCount: 1,
        diff: { added: [], removed: [], thresholdChanges: [] },
      }],
      currentVersion: 2, total: 1,
    });
    await act(async () => {
      root.render(createElement(PolicyVersionsModal, { open: true, onClose: () => {} }));
    });
    expect(container.textContent).not.toContain('评估未过');
    expect(container.textContent).not.toContain('评估待定');
  });
});
