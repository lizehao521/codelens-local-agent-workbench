import { describe, expect, it } from 'vitest';
import { repairJson } from '../src/utils/json-repair.js';

type RepairResult = { ok: boolean; value?: unknown; error?: unknown };

const repair = (input: string): RepairResult => repairJson(input) as unknown as RepairResult;

describe('repairJson 对「截断 + 尾随逗号」的组合输入', () => {
  it('对 {"a": 1, 这种被截断且末尾是逗号的输入返回 ok=true 且 value 为 {a:1}', () => {
    const r = repair('{"a": 1,');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ a: 1 });
  });

  it('对 {"a": 1, "b": [1, 2, 这种嵌套截断且末尾是逗号的输入返回 ok=true 且 value 为完整对象', () => {
    const r = repair('{"a": 1, "b": [1, 2,');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ a: 1, b: [1, 2] });
  });

  it('对真正无法还原的 {"a": } 仍返回 ok=false 且不产出 value', () => {
    const r = repair('{"a": }');
    expect(r.ok).toBe(false);
    expect(r.value).toBeUndefined();
  });
});
