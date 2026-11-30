/**
 * code-review 组件代码风格维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：风格规范的 .ts 文件返回空数组
 *  - 异常：含尾随空格/超长行/命名违规的 .ts 文件返回建议级问题
 *  - 不适用：.json 文件返回空数组（非 STYLE_EXT）；带 skipReason 返回空数组
 */

import { describe, expect, it } from 'vitest';
import { checkStyle } from '../../src/services/code-review/dimension-checkers/style.checker.js';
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

describe('checkStyle · 代码风格', () => {
  it('风格规范的 .ts 文件返回空数组（正常）', async () => {
    const content = 'export const myVariable = 1;\nexport function myFunc() { return myVariable; }\n';
    const issues = await checkStyle(file('ok.ts', content), config);
    expect(issues).toEqual([]);
  });

  it('含尾随空格的 .ts 文件返回建议级问题（异常）', async () => {
    const content = 'const x = 1;   \nexport { x };\n';
    const issues = await checkStyle(file('trailing.ts', content), config);
    expect(issues.some((i) => i.description.includes('尾随空格'))).toBe(true);
    expect(issues[0]!.severity).toBe('建议');
  });

  it('含超长行的 .ts 文件返回建议级问题（异常）', async () => {
    const longLine = 'const x = "' + 'y'.repeat(130) + '";\n';
    const issues = await checkStyle(file('longline.ts', longLine), config);
    expect(issues.some((i) => i.description.includes('行长度超限'))).toBe(true);
  });

  it('含命名违规的 .ts 文件返回建议级问题（异常）', async () => {
    const content = 'const MyVariable = 1;\nexport { MyVariable };\n';
    const issues = await checkStyle(file('naming.ts', content), config);
    expect(issues.some((i) => i.description.includes('命名约定'))).toBe(true);
  });
});

describe('checkStyle · 不适用场景', () => {
  it('.json 文件返回空数组（非 STYLE_EXT）', async () => {
    const f: ScannedFile = {
      relativePath: 'x.json',
      absolutePath: 'x.json',
      layer: 'config',
      extension: '.json',
      size: 10,
      content: '{ "key": "value" }\n',
    };
    const issues = await checkStyle(f, config);
    expect(issues).toEqual([]);
  });

  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...file('x.ts', 'const x = 1;\n'),
      skipReason: 'UNSUPPORTED_FILE',
    };
    const issues = await checkStyle(f, config);
    expect(issues).toEqual([]);
  });
});