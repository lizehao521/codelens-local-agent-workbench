/**
 * code-review 组件圈复杂度维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：低复杂度的 .ts 文件返回空数组
 *  - 异常：含嵌套分支超阈值的 .ts 文件返回重要级问题含复杂度值
 *  - 不适用：.css 文件返回空数组（非 TS/JS）；带 skipReason 返回空数组
 */

import { describe, expect, it } from 'vitest';
import { checkComplexity } from '../../src/services/code-review/dimension-checkers/complexity.checker.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { ScannedFile } from '../../src/services/code-review/file-scanner.js';

const config = loadReviewConfig({});

function file(rel: string, content: string): ScannedFile {
  const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase();
  return {
    relativePath: rel,
    absolutePath: rel,
    layer: 'server',
    extension: ext,
    size: content.length,
    content,
  };
}

const HIGH_COMPLEXITY = `function complex(a: number, b: number, c: number, d: number, e: number): number {
  let r = 0;
  if (a > 0) r += 1;
  if (b > 0) r += 2;
  if (c > 0) r += 3;
  if (d > 0) r += 4;
  if (e > 0) r += 5;
  if (a > b) r += 6;
  if (b > c) r += 7;
  if (c > d) r += 8;
  if (d > e) r += 9;
  if (a > c) r += 10;
  return r;
}
export { complex };
`;

describe('checkComplexity · 圈复杂度', () => {
  it('低复杂度的 .ts 文件返回空数组（正常）', async () => {
    const content = 'export function simple(x: number) { return x * 2; }\n';
    const issues = await checkComplexity(file('simple.ts', content), config);
    expect(issues).toEqual([]);
  });

  it('含嵌套分支超阈值的 .ts 文件返回重要级问题含复杂度值（异常）', async () => {
    const issues = await checkComplexity(file('complex.ts', HIGH_COMPLEXITY), config);
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues[0]!.dimension).toBe('圈复杂度');
    expect(issues[0]!.severity).toBe('重要');
    expect(issues[0]!.description).toMatch(/圈复杂度 \d+/);
    const match = /圈复杂度 (\d+)/.exec(issues[0]!.description);
    expect(match).not.toBeNull();
    expect(parseInt(match![1]!, 10)).toBeGreaterThan(10);
  });
});

describe('checkComplexity · 不适用场景', () => {
  it('.css 文件返回空数组（非 TS/JS）', async () => {
    const f: ScannedFile = {
      relativePath: 'x.css',
      absolutePath: 'x.css',
      layer: 'client',
      extension: '.css',
      size: 10,
      content: 'body { color: red; }\n',
    };
    const issues = await checkComplexity(f, config);
    expect(issues).toEqual([]);
  });

  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...file('x.ts', 'export const x = 1;\n'),
      skipReason: 'UNSUPPORTED_FILE',
    };
    const issues = await checkComplexity(f, config);
    expect(issues).toEqual([]);
  });
});