/**
 * code-review 组件死代码维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：无死代码的 .ts 文件返回空数组
 *  - 异常：含未使用 import/变量的 .ts 文件返回建议级问题
 *  - 不适用：.json 文件返回空数组（非 TS/JS）；带 skipReason 返回空数组
 */

import { describe, expect, it } from 'vitest';
import { checkDeadCode } from '../../src/services/code-review/dimension-checkers/dead-code.checker.js';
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

describe('checkDeadCode · 死代码', () => {
  it('无死代码的 .ts 文件返回空数组（正常）', async () => {
    const content = 'export const used = 1;\nexport function foo() { return used; }\n';
    const issues = await checkDeadCode(file('clean.ts', content), config);
    expect(issues).toEqual([]);
  });

  it('含未使用 import 的 .ts 文件返回建议级问题（异常）', async () => {
    const content = 'import { unused } from "./mod";\nexport const x = 1;\n';
    const issues = await checkDeadCode(file('unused-import.ts', content), config);
    expect(issues.some((i) => i.description.includes('未使用导入'))).toBe(true);
    expect(issues[0]!.severity).toBe('建议');
  });

  it('含未使用变量的 .ts 文件返回建议级问题（异常）', async () => {
    const content = 'const unusedVar = 42;\nexport const x = 1;\n';
    const issues = await checkDeadCode(file('unused-var.ts', content), config);
    expect(issues.some((i) => i.description.includes('未使用变量'))).toBe(true);
  });
});

describe('checkDeadCode · 不适用场景', () => {
  it('.json 文件返回空数组（非 TS/JS）', async () => {
    const f: ScannedFile = {
      relativePath: 'x.json',
      absolutePath: 'x.json',
      layer: 'config',
      extension: '.json',
      size: 10,
      content: '{ "key": "value" }\n',
    };
    const issues = await checkDeadCode(f, config);
    expect(issues).toEqual([]);
  });

  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...file('x.ts', 'export const x = 1;\n'),
      skipReason: 'FILE_TOO_LARGE',
    };
    const issues = await checkDeadCode(f, config);
    expect(issues).toEqual([]);
  });
});