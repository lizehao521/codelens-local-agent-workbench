import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../../src/tools/builtin/expression-parser.js';

const evaluate = evaluateExpression as unknown as (expression: string, base?: number) => unknown;

function extractNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (!value || typeof value !== 'object') return undefined;

  const record = value as Record<string, unknown>;
  const keys = ['value', 'result', 'numericValue', 'answer', 'output', 'data'];
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === 'number') return candidate;
    if (typeof candidate === 'string') {
      const parsed = Number(candidate);
      if (candidate.trim() !== '' && Number.isFinite(parsed)) return parsed;
    }
    if (candidate && typeof candidate === 'object') {
      const nested = extractNumber(candidate);
      if (nested !== undefined) return nested;
    }
  }
  return undefined;
}

describe('expression parser non-decimal constant-name digits', () => {
  it('parses a standalone e as the hexadecimal digit value 14', () => {
    expect(extractNumber(evaluate('e', 16))).toBe(14);
  });

  it('parses a standalone e as the base-36 digit value 14', () => {
    expect(extractNumber(evaluate('e', 36))).toBe(14);
  });

  it('parses pi as the base-36 numeric digit sequence 918', () => {
    expect(extractNumber(evaluate('pi', 36))).toBe(918);
  });

  it('must not resolve e to the natural constant when base is 16', () => {
    expect(extractNumber(evaluate('e', 16))).not.toBe(Math.E);
  });

  it('must not resolve pi to the circle constant when base is 36', () => {
    expect(extractNumber(evaluate('pi', 36))).not.toBe(Math.PI);
  });

  it('still rejects a digit that is out of range for the requested base', () => {
    const result = evaluate('z', 16) as { ok: boolean };
    expect(result.ok).toBe(false);
  });

  it('keeps pi as the circle constant in base 10', () => {
    expect(extractNumber(evaluate('pi'))).toBe(Math.PI);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/tools/builtin/expression-parser.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/expression-parser.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/tools/builtin/expression-parser.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

