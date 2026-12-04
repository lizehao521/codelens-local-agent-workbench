// Round 22（全栈·前端）：回滚 toast 语义 —— 正常回滚追加新版本时不得宣称「未产生新版本」。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PolicyVersionsModal } from '../src/components/agent/PolicyVersionsModal';
import { useUiStore } from '../src/stores/uiStore';

vi.mock('../src/services/api', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPolicyVersions: vi.fn(),
    rollbackPolicy: vi.fn(),
  };
});

import { getPolicyVersions, rollbackPolicy } from '../src/services/api';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function versionList(currentVersion: number) {
  return {
    versions: [
      {
        version: currentVersion,
        parentVersion: currentVersion - 1,
        sourceJudgment: 'judge:run:9:x',
        createdAt: 1,
        current: true,
        lessonCount: 1,
        diff: { added: [], removed: [], thresholdChanges: [] },
      },
      {
        version: 3,
        parentVersion: 2,
        sourceJudgment: 'judge:run:7:x',
        createdAt: 1,
        current: false,
        lessonCount: 1,
        diff: { added: [], removed: [], thresholdChanges: [] },
      },
    ],
    currentVersion,
    total: 2,
  };
}

function findButton(text: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('button'));
  const hit = buttons.find((b) => (b.textContent ?? '').includes(text));
  if (!hit) throw new Error(`button not found: ${text}`);
  return hit as HTMLButtonElement;
}

async function click(btn: HTMLButtonElement): Promise<void> {
  await act(async () => {
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useUiStore.setState({ toasts: [] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('回滚 toast 语义（追加 vs 幂等）', () => {
  it('正常回滚（追加新版本 v5）时不得宣称「未产生新版本」', async () => {
    vi.mocked(getPolicyVersions as unknown as () => Promise<unknown>).mockResolvedValue(versionList(4));
    vi.mocked(rollbackPolicy as unknown as (v: number) => Promise<unknown>).mockResolvedValue({
      rolledBackTo: 3,
      currentVersion: 5,
    });
    await act(async () => {
      root.render(createElement(PolicyVersionsModal, { open: true, onClose: () => {} }));
    });
    await click(findButton('回滚到此版'));
    await click(findButton('确认'));
    const msgs = useUiStore.getState().toasts.map((t) => t.message);
    expect(msgs.length).toBeGreaterThan(0);
    const msg = msgs[msgs.length - 1] ?? '';
    expect(msg).toContain('已回滚到 v3');
    expect(msg).not.toContain('未产生新版本');
    expect(msg).toContain('追加为 v5');
  });

  it('幂等回滚（currentVersion 与回滚前一致）时如实说明未产生新版本', async () => {
    vi.mocked(getPolicyVersions as unknown as () => Promise<unknown>).mockResolvedValue(versionList(4));
    vi.mocked(rollbackPolicy as unknown as (v: number) => Promise<unknown>).mockResolvedValue({
      rolledBackTo: 3,
      currentVersion: 4,
    });
    await act(async () => {
      root.render(createElement(PolicyVersionsModal, { open: true, onClose: () => {} }));
    });
    await click(findButton('回滚到此版'));
    await click(findButton('确认'));
    const msgs = useUiStore.getState().toasts.map((t) => t.message);
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs[msgs.length - 1] ?? '').toContain('未产生新版本');
  });
});