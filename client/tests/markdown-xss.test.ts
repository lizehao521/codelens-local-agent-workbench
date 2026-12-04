// D3：Markdown XSS 回归防线 —— 锁 react-markdown 默认 urlTransform（javascript: 链接不落地）
// 与「默认禁原始 HTML」两条既有安全语义，防止依赖升级/自定义组件改写时静默失效。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MarkdownContent } from '../src/components/result/MarkdownContent';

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

function render(content: string): void {
  act(() => {
    root.render(createElement(MarkdownContent, { content }));
  });
}

describe('MarkdownContent XSS 防线（D3）', () => {
  it('javascript: 链接不得成为可点击 href', () => {
    render('[点我](javascript:alert(1))');
    const anchors = container.querySelectorAll('a');
    for (const a of anchors) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
    }
  });

  it('data:text/html 链接同样被拦', () => {
    render('[x](data:text/html,<script>alert(1)</script>)');
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^data:text\/html/i);
    }
  });

  it('原始 HTML 不渲染为元素（默认禁 raw HTML）', () => {
    render('<img src=x onerror=alert(1)>');
    expect(container.querySelectorAll('img').length).toBe(0);
  });

  it('正常链接仍渲染且带 noopener noreferrer', () => {
    render('[docs](https://example.com/a)');
    const a = container.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com/a');
    expect(a?.getAttribute('rel')).toContain('noopener');
    expect(a?.getAttribute('target')).toBe('_blank');
  });
});
