// Round 30（全栈·前端）：diff 文件头 +++/--- 不得被着色成增删行。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ToolCallDiff } from '../src/components/agent/ToolCallDiff';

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

const items = [
  {
    path: 'a.txt',
    added: 1,
    removed: 1,
    preview: ['--- a.txt', '+++ b.txt', '@@ -1 +1 @@', '-old', '+new'].join('\n'),
  },
] as never;

function lineEl(text: string): HTMLElement | null {
  const nodes = Array.from(container.querySelectorAll('pre div'));
  return (nodes.find((n) => n.textContent === text) as HTMLElement | undefined) ?? null;
}

describe('ToolCallDiff 文件头着色', () => {
  it('+++ / --- 文件头不得使用增删行颜色（避免误读整文件增删）', async () => {
    await act(async () => {
      root.render(createElement(ToolCallDiff, { items }));
    });
    const plusHeader = lineEl('+++ b.txt');
    const minusHeader = lineEl('--- a.txt');
    expect(plusHeader).not.toBeNull();
    expect(minusHeader).not.toBeNull();
    expect(plusHeader!.className).not.toContain('text-success');
    expect(minusHeader!.className).not.toContain('text-danger');
  });

  it('真正的增删行仍按颜色区分（对照）', async () => {
    await act(async () => {
      root.render(createElement(ToolCallDiff, { items }));
    });
    expect(lineEl('+new')!.className).toContain('text-success');
    expect(lineEl('-old')!.className).toContain('text-danger');
  });
});