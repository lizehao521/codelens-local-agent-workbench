import { describe, expect, it } from 'vitest';
import { repairJson } from '../../src/utils/json-repair.js';

type RepairResult = { ok: boolean; value?: unknown; error?: unknown };

const repair = (input: string): RepairResult => repairJson(input) as unknown as RepairResult;

describe('repairJson 对「截断 + 尾随逗号」的组合输入', () => {
  it('对 {"a": 1, 这种被截断且末尾是逗号的输入返回 ok=true 且 value 为 {a:1}', () => {
    const r = repair('{"a": 1,');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ a: 1 });
    expect(r.value).not.toBeUndefined();
  });

  it('对 {"a": 1, "b": [1, 2, 这种嵌套截断且末尾是逗号的输入返回 ok=true 且 value 为完整对象', () => {
    const r = repair('{"a": 1, "b": [1, 2,');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ a: 1, b: [1, 2] });
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/json-repair.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/json-repair.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/json-repair.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

