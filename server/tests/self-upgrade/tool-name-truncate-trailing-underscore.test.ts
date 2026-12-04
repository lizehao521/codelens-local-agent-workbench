import { describe, expect, it } from 'vitest';
import * as toolNameModule from '../../src/utils/tool-name.js';

interface ToolNameModule {
  sanitizeToolName: (name: string) => string;
  uniquifyWireNames: (canonicals: string[]) => unknown;
  assertCanonicalName: (name: string) => unknown;
}

const mod = toolNameModule as unknown as ToolNameModule;

function collectWireNames(result: unknown): string[] {
  if (Array.isArray(result)) {
    return result.filter((item): item is string => typeof item === 'string');
  }
  if (result instanceof Map) {
    return [...result.values()].filter((item): item is string => typeof item === 'string');
  }
  if (result !== null && typeof result === 'object') {
    return Object.values(result as Record<string, unknown>).filter(
      (item): item is string => typeof item === 'string',
    );
  }
  return [];
}

const LONG_WITH_BOUNDARY_SEPARATOR = 'a'.repeat(63) + '_' + 'bcdefghijklmnop';
const LONG_MULTI_SEGMENT = 'seg_'.repeat(20);
const LONG_WITH_TRAILING_SEPARATOR = 'a'.repeat(63) + '_';

describe('sanitizeToolName 先修剪后截断遗留的尾随下划线', () => {
  it('超长线名截断到 64 字节后末字符是字母或数字', () => {
    const wire = mod.sanitizeToolName(LONG_WITH_BOUNDARY_SEPARATOR);
    expect(typeof wire).toBe('string');
    expect(wire.length).toBeGreaterThan(0);
    expect(wire).toMatch(/[A-Za-z0-9]$/);
    expect(() => mod.assertCanonicalName(wire)).not.toThrow();
  });

  it('多段规范名的截断点落在分隔符上时结果不以 _ 结尾', () => {
    const wire = mod.sanitizeToolName(LONG_MULTI_SEGMENT);
    expect(wire.endsWith('_')).toBe(false);
    expect(wire).toMatch(/[A-Za-z0-9]$/);
    expect(() => mod.assertCanonicalName(wire)).not.toThrow();
  });

  it('冲突改名后的线名不含连续下划线 __，也不以 _ 结尾且互不相同', () => {
    const wires = collectWireNames(
      mod.uniquifyWireNames([
        LONG_WITH_BOUNDARY_SEPARATOR,
        LONG_WITH_BOUNDARY_SEPARATOR,
        LONG_WITH_TRAILING_SEPARATOR,
      ]),
    );
    expect(wires.length).toBe(3);
    expect(wires.some((name) => name.includes('__'))).toBe(false);
    expect(wires.some((name) => name.endsWith('_'))).toBe(false);
    expect(new Set(wires).size).toBe(wires.length);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/tool-name.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/tool-name.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/tool-name.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

