/**
 * code-review 组件语法正确性维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：语法正确的 .ts/.css/.html/.json 文件返回空数组
 *  - 异常：含语法错误的 .ts 文件返回阻塞级问题；.css/.html/.json 各返回对应解析问题
 *  - 不适用：带 skipReason 的扫描条目返回空数组
 */

import { describe, expect, it } from 'vitest';
import { checkSyntax } from '../../src/services/code-review/dimension-checkers/syntax.checker.js';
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

describe('checkSyntax · 语法正确性', () => {
  it('含语法错误的 .ts 文件返回阻塞级问题含行号（异常）', async () => {
    const issues = await checkSyntax(file('bad.ts', 'const x = ;\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.dimension).toBe('语法正确性');
    expect(issues[0]!.severity).toBe('阻塞');
    expect(issues[0]!.line).toBeGreaterThanOrEqual(1);
  });

  it('正常的 .ts 文件返回空数组（正常）', async () => {
    const issues = await checkSyntax(file('ok.ts', 'export const x = 1;\n'), config);
    expect(issues).toEqual([]);
  });

  it('CSS 花括号未闭合返回阻塞级问题（异常）', async () => {
    const issues = await checkSyntax(file('bad.css', 'body { color: red;\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.dimension).toBe('语法正确性');
    expect(issues[0]!.severity).toBe('阻塞');
  });

  it('正常的 .css 文件返回空数组（正常）', async () => {
    const issues = await checkSyntax(file('ok.css', 'body { color: red; }\n'), config);
    expect(issues).toEqual([]);
  });

  it('HTML 标签嵌套不匹配返回阻塞级问题（异常）', async () => {
    const issues = await checkSyntax(file('bad.html', '<div><span></div>\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('阻塞');
  });

  it('正常的 .html 文件返回空数组（正常）', async () => {
    const issues = await checkSyntax(file('ok.html', '<div><span></span></div>\n'), config);
    expect(issues).toEqual([]);
  });

  it('JSON 解析错误返回阻塞级问题（异常）', async () => {
    const issues = await checkSyntax(file('bad.json', '{ "key": "value", }\n'), config);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.severity).toBe('阻塞');
  });

  it('正常的 .json 文件返回空数组（正常）', async () => {
    const issues = await checkSyntax(file('ok.json', '{ "key": "value" }\n'), config);
    expect(issues).toEqual([]);
  });
});

describe('checkSyntax · 不适用场景', () => {
  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...file('x.ts', 'const x = ;\n'),
      skipReason: 'FILE_NOT_FOUND',
    };
    const issues = await checkSyntax(f, config);
    expect(issues).toEqual([]);
  });
});