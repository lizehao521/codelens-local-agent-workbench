/**
 * code-review 组件注释生成服务单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - 注释生成后原代码行顺序一致（语义零改变）
 *  - diff 生成正确
 *  - LOGIC_UNINFERRABLE 标记
 *  - FILE_MODIFIED_CONFLICT 中止
 *  - 入参校验失败抛 AppError
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readFile } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import { AnnotateService } from '../../src/services/code-review/annotate.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { UpstreamMessage, Usage } from '../../src/types/index.js';
import type { AnnotateRequest, AnnotateExecutionContext, ScannedFile } from '../../src/services/code-review/types.js';

vi.mock('../../src/services/code-review/file-scanner.js', () => ({
  scanFiles: vi.fn(),
}));

import { scanFiles } from '../../src/services/code-review/file-scanner.js';

let db: Db;
let sandboxRoot: string;
let repo: ReportRepository;
const config = loadReviewConfig({});

const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };

function ctx(): AnnotateExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function req(scope: string): AnnotateRequest {
  return { scope, granularity: '文件级', language: 'zh-CN', adversarial: null };
}

function scannedFile(rel: string, abs: string, content: string): ScannedFile {
  return { relativePath: rel, absolutePath: abs, layer: 'server', extension: '.ts', size: content.length, content };
}

function makeAdapter(content: string): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  return {
    chat: vi.fn().mockResolvedValue({ content, finishReason: 'stop', usage, toolCalls: [] }),
  } as unknown as OpenAICompatibleAdapter;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-annotate-'));
  repo = new ReportRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
  vi.restoreAllMocks();
});

describe('AnnotateService · 注释生成', () => {
  it('原代码行顺序一致 + diff 生成 + annotationCount 正确', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.mocked(scanFiles).mockResolvedValue([scannedFile('test.ts', abs, original)]);
    const adapter = makeAdapter(annotated);
    const svc = new AnnotateService(repo, config, adapter, creds);
    const result = await svc.annotate(req('test.ts'), ctx());
    expect(result.annotatedContent).toBe(annotated);
    expect(result.annotationCount).toBe(1);
    expect(result.status).toBe('待确认');
    expect(result.diff).toMatch(/@@/);
    expect(result.diff).toContain('+// 导出 x');
  });

  it('LOGIC_UNINFERRABLE：无注释行前置的代码行标记为不可推断', async () => {
    const original = 'const x = 1;\nconst y = 2;\n';
    const annotated = '// 声明 x\nconst x = 1;\nconst y = 2;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.mocked(scanFiles).mockResolvedValue([scannedFile('test.ts', abs, original)]);
    const adapter = makeAdapter(annotated);
    const svc = new AnnotateService(repo, config, adapter, creds);
    const result = await svc.annotate(req('test.ts'), ctx());
    expect(result.uninferrableLines).toContain(2);
  });
});

describe('AnnotateService · FILE_MODIFIED_CONFLICT', () => {
  it('注释生成过程中原文件被外部修改 → 抛错中止', async () => {
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, 'modified content', 'utf8');
    vi.mocked(scanFiles).mockResolvedValue([scannedFile('test.ts', abs, 'original content')]);
    const adapter = makeAdapter('// 注释\noriginal content\n');
    const svc = new AnnotateService(repo, config, adapter, creds);
    await expect(svc.annotate(req('test.ts'), ctx())).rejects.toThrow('FILE_MODIFIED_CONFLICT');
  });
});

describe('AnnotateService · 入参校验', () => {
  it('缺少 scope → 抛 AppError 含 TOOL_INVALID_ARGS', async () => {
    const adapter = makeAdapter('{}');
    const svc = new AnnotateService(repo, config, adapter, creds);
    const badReq = { scope: '', granularity: '文件级', language: 'zh-CN', adversarial: null };
    await expect(svc.annotate(badReq as AnnotateRequest, ctx())).rejects.toThrow('TOOL_INVALID_ARGS');
  });
});

describe('AnnotateService · 语义零改变校验', () => {
  it('LLM 返回内容改变原代码行 → 抛 SEMANTIC_CHANGE_DETECTED', async () => {
    const original = 'export const x = 1;\n';
    const annotated = 'export const y = 2;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.mocked(scanFiles).mockResolvedValue([scannedFile('test.ts', abs, original)]);
    const adapter = makeAdapter(annotated);
    const svc = new AnnotateService(repo, config, adapter, creds);
    await expect(svc.annotate(req('test.ts'), ctx())).rejects.toThrow('SEMANTIC_CHANGE_DETECTED');
  });
});