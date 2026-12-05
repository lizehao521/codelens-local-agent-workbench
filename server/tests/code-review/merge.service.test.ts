/**
 * code-review 组件注释合并服务单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - merge 成功状态"已合并"，原文件被注释后代码替换
 *  - rollback 恢复合并前状态
 *  - 超时返回 CONFIRMATION_TIMEOUT（status='已超时'）
 *  - 写入失败状态"已回滚"，原文件保持写入前状态
 *  - 非待确认状态拒绝操作
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { readFile, mkdir, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import { MergeService } from '../../src/services/code-review/merge.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import { CheckpointService } from '../../src/services/tx/checkpoint.service.js';
import type { AnnotationResult, MergeExecutionContext } from '../../src/services/code-review/types.js';

// 写入失败注入：CI 以 root 运行，chmod 无效（root 绕过文件权限），
// 改用模块级 mock 精确模拟一次 writeFile 失败（其余调用透传真实实现）。
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      if ((globalThis as Record<string, unknown>).__injectWriteFail === true) {
        (globalThis as Record<string, unknown>).__injectWriteFail = false;
        throw new Error('EACCES: injected write failure');
      }
      return (actual.writeFile as (...a: unknown[]) => Promise<void>)(...args);
    },
  };
});

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: ReportRepository;
let config = loadReviewConfig({});
let checkpointService: CheckpointService;

function ctx(): MergeExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeResult(originalPath: string, annotated: string, confirmedBy: string): AnnotationResult {
  return {
    resultId: 'r-' + Math.random().toString(36).slice(2),
    originalPath,
    annotatedContent: annotated,
    diff: '',
    annotationCount: 1,
    status: '待确认',
    confirmedBy,
    uninferrableLines: [],
  };
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-merge-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await mkdir(sandboxRoot, { recursive: true });
  await mkdir(blobRoot, { recursive: true });
  repo = new ReportRepository(db);
  config = loadReviewConfig({});
  checkpointService = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('MergeService · merge 成功', () => {
  it('merge 后 status=已合并，原文件被注释后代码替换', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const result = makeResult('test.ts', annotated, new Date().toISOString());
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    const merged = await svc.merge(result.resultId, ctx());
    expect(merged.status).toBe('已合并');
    expect(await readFile(abs, 'utf8')).toBe(annotated);
  });
});

describe('MergeService · rollback', () => {
  it('rollback 恢复合并前状态，status=已回滚', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const result = makeResult('test.ts', annotated, new Date().toISOString());
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    await svc.merge(result.resultId, ctx());
    const rolled = await svc.rollback(result.resultId, ctx());
    expect(rolled.status).toBe('已回滚');
    expect(await readFile(abs, 'utf8')).toBe(original);
  });
});

describe('MergeService · 确认超时', () => {
  it('超过 confirmTimeoutMs → status=已超时', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const old = new Date(0).toISOString();
    const result = makeResult('test.ts', annotated, old);
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    const merged = await svc.merge(result.resultId, ctx());
    expect(merged.status).toBe('已超时');
  });
});

describe('MergeService · 写入失败已回滚', () => {
  it('写入失败 → status=已回滚，原文件保持写入前状态', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const result = makeResult('test.ts', annotated, new Date().toISOString());
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    (globalThis as Record<string, unknown>).__injectWriteFail = true;
    const merged = await svc.merge(result.resultId, ctx());
    expect(merged.status).toBe('已回滚');
    expect(await readFile(abs, 'utf8')).toBe(original);
  });
});

describe('MergeService · 状态校验', () => {
  it('非待确认状态 merge → 抛 INVALID_STATE', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const result = makeResult('test.ts', annotated, new Date().toISOString());
    result.status = '已合并';
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    await expect(svc.merge(result.resultId, ctx())).rejects.toThrow('INVALID_STATE');
  });

  it('不存在的 resultId → 抛 NOT_FOUND', async () => {
    const svc = new MergeService(repo, config, checkpointService);
    await expect(svc.merge('nonexistent', ctx())).rejects.toThrow('NOT_FOUND');
  });
});