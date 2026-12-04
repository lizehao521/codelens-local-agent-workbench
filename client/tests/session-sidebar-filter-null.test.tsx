// Round 28（全栈·前端）：会话搜索过滤对缺省 title/model 不得崩溃。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SessionSidebar } from '../src/components/layout/SessionSidebar';
import { useServerSessionStore } from '../src/stores/serverSessionStore';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useServerSessionStore.setState({
    sessions: [
      { id: 's1', title: undefined, model: undefined, updatedAt: 1 } as never,
      { id: 's2', title: '正常会话', model: 'group/group', updatedAt: 2 } as never,
    ],
    activeSessionId: null,
    listLoading: false,
    lastError: null,
  } as never);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function searchInput(): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>('[aria-label="搜索会话"]');
}

describe('SessionSidebar 搜索过滤脏数据防御', () => {
  it('缺省 title/model 的会话在搜索时不导致侧栏崩溃', async () => {
    await act(async () => {
      root.render(createElement(SessionSidebar, { onNavigate: () => {} }));
    });
    const input = searchInput();
    expect(input).not.toBeNull();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'group');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(searchInput()).not.toBeNull();
  });
});