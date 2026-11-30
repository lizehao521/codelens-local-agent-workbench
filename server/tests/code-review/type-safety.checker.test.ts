/**
 * code-review 组件类型安全维度检查器单元测试（任务 11.1）。
 *
 * 覆盖正常/异常/不适用三类场景：
 *  - 正常：类型干净的 .ts 文件返回空数组
 *  - 异常：含类型错误的 .ts 文件返回阻塞级问题含 TS 错误码
 *  - 不适用：.css 文件返回空数组（非 TS/JS）；带 skipReason 返回空数组
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkTypeSafety } from '../../src/services/code-review/dimension-checkers/type-safety.checker.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { ScannedFile } from '../../src/services/code-review/file-scanner.js';

const ROOT = process.cwd();
const config = loadReviewConfig({});

let proj: string;

function tsFile(rel: string, content: string): ScannedFile {
  return {
    relativePath: rel,
    absolutePath: path.join(proj, rel),
    layer: 'server',
    extension: '.ts',
    size: content.length,
    content,
  };
}

beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'codelens-typesafe-'));
  mkdirSync(path.join(proj, 'node_modules'), { recursive: true });
  const tsPkg = path.join(ROOT, 'node_modules', 'typescript');
  symlinkSync(tsPkg, path.join(proj, 'node_modules', 'typescript'), process.platform === 'win32' ? 'junction' : 'dir');
});

afterEach(() => {
  try {
    rmSync(proj, { recursive: true, force: true });
  } catch {
    /* noop */
  }
});

describe('checkTypeSafety · 类型安全', () => {
  it('类型干净的 .ts 文件返回空数组（正常）', async () => {
    writeFileSync(path.join(proj, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', noEmit: true, strict: true, types: [] },
      include: ['clean.ts'],
    }));
    writeFileSync(path.join(proj, 'clean.ts'), 'export const x: number = 42;\n');
    const f = tsFile('clean.ts', 'export const x: number = 42;\n');
    const issues = await checkTypeSafety(f, config);
    expect(issues).toEqual([]);
  }, 60_000);

  it('含类型错误的 .ts 文件返回阻塞级问题含 TS 错误码（异常）', async () => {
    writeFileSync(path.join(proj, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', noEmit: true, strict: true, types: [] },
      include: ['bad.ts'],
    }));
    writeFileSync(path.join(proj, 'bad.ts'), 'const n: number = "not a number";\nexport { n };\n');
    const f = tsFile('bad.ts', 'const n: number = "not a number";\nexport { n };\n');
    const issues = await checkTypeSafety(f, config);
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues[0]!.dimension).toBe('类型安全');
    expect(issues[0]!.severity).toBe('阻塞');
    expect(issues[0]!.description).toMatch(/TS\d+/);
  }, 60_000);
});

describe('checkTypeSafety · 不适用场景', () => {
  it('.css 文件返回空数组（非 TS/JS）', async () => {
    const f: ScannedFile = {
      relativePath: 'x.css',
      absolutePath: 'x.css',
      layer: 'client',
      extension: '.css',
      size: 10,
      content: 'body { color: red; }\n',
    };
    const issues = await checkTypeSafety(f, config);
    expect(issues).toEqual([]);
  });

  it('带 skipReason 的扫描条目返回空数组', async () => {
    const f: ScannedFile = {
      ...tsFile('x.ts', 'export const x = 1;\n'),
      skipReason: 'FILE_NOT_FOUND',
    };
    const issues = await checkTypeSafety(f, config);
    expect(issues).toEqual([]);
  });
});