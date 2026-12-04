// Round 24（全栈·前端）：pct 对非有限数不得泄漏 NaN%/Infinity%。
import { describe, expect, it } from 'vitest';
import { pct } from '../src/components/agent/judge-run-badges';

describe('pct 非有限数防御', () => {
  it('正常比例仍按百分比四舍五入', () => {
    expect(pct(0.873)).toBe('87%');
    expect(pct(1)).toBe('100%');
  });

  it('NaN / Infinity 显示占位符而不是 NaN% / Infinity%', () => {
    expect(pct(Number.NaN)).toBe('—');
    expect(pct(Number.POSITIVE_INFINITY)).toBe('—');
    expect(pct(Number.NEGATIVE_INFINITY)).toBe('—');
  });

  it('输出中不得出现 NaN 或 Infinity 字面', () => {
    expect(pct(Number.NaN)).not.toContain('NaN');
    expect(pct(Number.POSITIVE_INFINITY)).not.toContain('Infinity');
  });
});