// Round N5-2（前端 D1）：StatusBadge 未知 tone 不得渲染字面 undefined、兜底样式不得丢失。
//   - 原实现 `TONE_CLASS[tone]` 对未知 tone（如 'future'）得 undefined，className 出现 "undefined"；
//   - 修复后 `TONE_CLASS[tone] ?? TONE_CLASS.muted` 回退 muted 样式。
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusBadge, type StatusBadgeTone } from '../src/components/common/StatusBadge';

describe('StatusBadge 未知 tone 兜底', () => {
  it('未知 tone 不得渲染 undefined，回退 muted 样式', () => {
    const html = renderToStaticMarkup(<StatusBadge tone={'future' as StatusBadgeTone}>x</StatusBadge>);
    expect(html).not.toContain('undefined');
    expect(html).toContain('bg-bg-inset');
  });
  it('已知 tone 样式不变', () => {
    expect(renderToStaticMarkup(<StatusBadge tone="success">x</StatusBadge>)).toContain('bg-success-subtle');
    expect(renderToStaticMarkup(<StatusBadge tone="danger">x</StatusBadge>)).toContain('bg-danger-subtle');
  });
});
