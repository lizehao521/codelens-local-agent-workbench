/**
 * code-review 组件安全模式维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：无安全形态的 .ts 文件返回空数组
 *  - 异常：含硬编码密钥/eval 的 .ts 文件返回阻塞级问题
 *  - 不适用：带 skipReason 的扫描条目返回空数组
 */

import { describe, expect, it } from 'vitest';
import { checkSecurityPattern } from '../../src/services/code-review/dimension-checkers/security-pattern.checker.js';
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

describe('checkSecurityPattern · 安全模式', () => {
  it('无安全形态的 .ts 文件返回空数组（正常）', async () => {
    const content = 'export const config = { port: 3000 };\nexport { config };\n';
    const issues = await checkSecurityPattern(file('safe.ts', content), config);
    expect(issues).toEqual([]);
  });

  it('含硬编码 API_KEY 的 .ts 文件返回阻塞级问题（异常）', async () => {
    const content = 'const API_KEY = "sk-12345678";\nexport { API_KEY };\n';
    const issues = await checkSecurityPattern(file('apikey.ts', content), config);
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues[0]!.dimension).toBe('安全模式');
    expect(issues[0]!.severity).toBe('阻塞');
    expect(issues[0]!.description).toContain('硬编码');
  });

  it('含 eval 的 .ts 文件返回阻塞级问题（异常）', async () => {
    const content = 'export function run(input: string) { return eval(input); }\n';
    const issues = await checkSecurityPattern(file('eval.ts', content), config);
    expect(issues.some((i) => i.description.includes('eval'))).toBe(true);
    expect(issues[0]!.severity).toBe('阻塞');
  });
});

describe('checkSecurityPattern · 不适用场景', () => {
  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...file('x.ts', 'const x = 1;\n'),
      skipReason: 'FILE_NOT_FOUND',
    };
    const issues = await checkSecurityPattern(f, config);
    expect(issues).toEqual([]);
  });
});