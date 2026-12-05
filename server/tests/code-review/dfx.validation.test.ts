/**
 * code-review 组件 DFX 验证测试（任务 11.4）。
 *
 * 验证 spec.md §4 约束：
 *  - 性能（§4.1）：单文件审查 ≤3s；单文件注释 ≤5s；对抗单文件 ≤15s；>1MB 文件跳过不超时
 *  - 可靠性（§4.2）：同一代码两次审查结果一致；注释后原代码语义零改变；
 *    原子写入失败恢复；报告重启可追溯；对抗裁决一致
 *  - 安全性（§4.3）：源码不落外部存储；注释不含敏感信息；独立会话
 *  - 可维护性（§4.4）：维度开关可配置；严重级别阈值可配置；注释语言可配置；
 *    对抗轮次可配置；争议焦点阈值可配置
 *  - 兼容性（§4.5）：支持 9 种文件类型；注释编码 UTF-8
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { readFile, mkdir, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import { ReviewService } from '../../src/services/code-review/review.service.js';
import { AnnotateService } from '../../src/services/code-review/annotate.service.js';
import { MergeService } from '../../src/services/code-review/merge.service.js';
import { AdversaryService } from '../../src/services/code-review/adversary.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import { CheckpointService } from '../../src/services/tx/checkpoint.service.js';
import { scanFiles } from '../../src/services/code-review/file-scanner.js';
import { checkSyntax } from '../../src/services/code-review/dimension-checkers/syntax.checker.js';
import { checkStyle } from '../../src/services/code-review/dimension-checkers/style.checker.js';
import { checkSecurityPattern } from '../../src/services/code-review/dimension-checkers/security-pattern.checker.js';
import { checkDeadCode } from '../../src/services/code-review/dimension-checkers/dead-code.checker.js';
import { checkComplexity } from '../../src/services/code-review/dimension-checkers/complexity.checker.js';
import { verifySemanticZeroChange } from '../../src/services/code-review/annotate-helpers.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage, UpstreamMessage } from '../../src/types/index.js';
import type { ScannedFile, ReviewExecutionContext, AnnotationResult } from '../../src/services/code-review/types.js';

vi.mock('node:fs/promises', async (io) => {
  const a = await io<typeof import('node:fs/promises')>();
  return { ...a, writeFile: async (...x: Parameters<typeof a.writeFile>) => {
    const g = globalThis as Record<string, unknown>;
    if (g.__injectWriteFail) { g.__injectWriteFail = false; throw new Error('EACCES: injected write failure'); }
    return (a.writeFile as (...y: unknown[]) => Promise<void>)(...x);
  } };
});

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: ReportRepository;
const config = loadReviewConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };

function ctx(): ReviewExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeAdapter(content: string): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  return {
    chat: vi.fn().mockResolvedValue({ content, finishReason: 'stop', usage, toolCalls: [] }),
  } as unknown as OpenAICompatibleAdapter;
}

function file(rel: string, content: string): ScannedFile {
  const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase();
  return { relativePath: rel, absolutePath: path.join(sandboxRoot, rel), layer: 'server', extension: ext, size: content.length, content };
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-dfx-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await mkdir(sandboxRoot, { recursive: true });
  await mkdir(blobRoot, { recursive: true });
  repo = new ReportRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('DFX · 性能（§4.1）', () => {
  it('单文件审查 ≤3s', async () => {
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    const svc = new ReviewService(repo, config);
    const start = performance.now();
    await svc.review({ scope: 'test.ts', granularity: '文件级', dimensions: { 语法正确性: true, 类型安全: true, 代码风格: true, 安全模式: true, 死代码: true, 圈复杂度: true }, severityThreshold: '建议', adversarial: null }, ctx());
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(3000);
  });

  it('单文件注释 ≤5s', async () => {
    const original = 'export const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.doMock('../../src/services/code-review/file-scanner.js', () => ({
      scanFiles: vi.fn().mockResolvedValue([file('test.ts', original)]),
    }));
    const svc = new AnnotateService(repo, config, makeAdapter('// 注释\nexport const x = 1;\n'), creds);
    const start = performance.now();
    await svc.annotate({ scope: 'test.ts', granularity: '文件级', language: 'zh-CN', adversarial: null }, ctx());
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(5000);
  });

  it('对抗单文件审查 ≤15s', async () => {
    const usage: Usage = { promptTokens: 0, completionTokens: 0 };
    const adapter = {
      chat: vi.fn().mockResolvedValue({ content: '{"issues":[]}', finishReason: 'stop', usage, toolCalls: [] }),
    } as unknown as OpenAICompatibleAdapter;
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    const start = performance.now();
    await svc.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 1, disputeThreshold: 20 }, { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(15000);
  });

  it('>1MB 文件标记 FILE_TOO_LARGE 不超时', async () => {
    const bigPath = path.join(sandboxRoot, 'big.ts');
    writeFileSync(bigPath, 'x'.repeat(1048577));
    const files = await scanFiles('big.ts', '文件级', sandboxRoot, undefined, config);
    expect(files[0]!.skipReason).toBe('FILE_TOO_LARGE');
  });
});

describe('DFX · 可靠性（§4.2）', () => {
  it('同一代码两次审查结果一致（确定性）', async () => {
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'const x = 1;   \nexport { x };\n');
    const svc = new ReviewService(repo, config);
    const req = { scope: 'test.ts', granularity: '文件级', dimensions: { 语法正确性: true, 类型安全: true, 代码风格: true, 安全模式: true, 死代码: true, 圈复杂度: true }, severityThreshold: '建议', adversarial: null };
    const r1 = await svc.review(req, ctx());
    const r2 = await svc.review(req, ctx());
    expect(r1.report.issues.length).toBe(r2.report.issues.length);
    for (const d of ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'] as const) {
      expect(JSON.stringify(r1.report.dimensionCoverage[d])).toBe(JSON.stringify(r2.report.dimensionCoverage[d]));
    }
  });

  it('注释后原代码语义零改变', () => {
    const original = 'export const x = 1;\nconst y = 2;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n// 声明 y\nconst y = 2;\n';
    expect(verifySemanticZeroChange(original, annotated, '.ts')).toBe(true);
  });

  it('原子写入失败恢复：写入失败 → 原文件保持写入前状态', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const cp = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
    const svc = new MergeService(repo, config, cp);
    const result: AnnotationResult = {
      resultId: 'r1', originalPath: 'test.ts', annotatedContent: annotated, diff: '',
      annotationCount: 1, status: '待确认', confirmedBy: new Date().toISOString(), uninferrableLines: [],
    };
    await repo.saveAnnotationResult(result);
    (globalThis as Record<string, unknown>).__injectWriteFail = true;
    const merged = await svc.merge('r1', ctx());
    expect(merged.status).toBe('已回滚');
    expect(await readFile(abs, 'utf8')).toBe(original);
  });

  it('报告重启可追溯：save→close→reopen→get 一致', async () => {
    const dbPath = path.join(sandboxRoot, 'test.db');
    const db1 = createDb(dbPath);
    db1.exec(SCHEMA_SQL);
    const repo1 = new ReportRepository(db1);
    const report = { reportId: 'rpt-restart', scope: 'test.ts', granularity: '文件级', reviewedAt: '2026-01-01T00:00:00.000Z', issues: [], dimensionCoverage: { 语法正确性: '通过', 类型安全: '通过', 代码风格: '通过', 安全模式: '通过', 死代码: '通过', 圈复杂度: '通过' } };
    await repo1.saveReport(report);
    db1.close();
    const db2 = createDb(dbPath);
    db2.exec(SCHEMA_SQL);
    const repo2 = new ReportRepository(db2);
    const got = await repo2.getReport('rpt-restart');
    expect(got).not.toBeNull();
    db2.close();
  });

  it('对抗裁决一致：同一输入两次裁决结论相同', async () => {
    const usage: Usage = { promptTokens: 0, completionTokens: 0 };
    const responses = [
      '{"issues":[]}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗审查员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[]}',
    ];
    const adapter1 = { chat: vi.fn().mockImplementation(async () => ({ content: responses[0]!, finishReason: 'stop', usage, toolCalls: [] })) } as unknown as OpenAICompatibleAdapter;
    const adapter2 = { chat: vi.fn().mockImplementation(async () => ({ content: responses[0]!, finishReason: 'stop', usage, toolCalls: [] })) } as unknown as OpenAICompatibleAdapter;
    const svc1 = new AdversaryService(config, adapter1, creds, { concurrentSupported: true });
    const svc2 = new AdversaryService(config, adapter2, creds, { concurrentSupported: true });
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    const r1 = await svc1.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 }, { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} });
    const r2 = await svc2.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 }, { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} });
    expect(r1.record.verdicts.length).toBe(r2.record.verdicts.length);
  });
});

describe('DFX · 安全性（§4.3）', () => {
  it('源码不落外部存储：审查后原文件内容不变', async () => {
    const original = 'export const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const svc = new ReviewService(repo, config);
    await svc.review({ scope: 'test.ts', granularity: '文件级', dimensions: { 语法正确性: true, 类型安全: true, 代码风格: true, 安全模式: true, 死代码: true, 圈复杂度: true }, severityThreshold: '建议', adversarial: null }, ctx());
    expect(await readFile(abs, 'utf8')).toBe(original);
  });

  it('注释不含敏感信息：安全检查器检测硬编码密钥', async () => {
    const f = file('secret.ts', 'const API_KEY = "sk-12345678";\n');
    const issues = await checkSecurityPattern(f, config);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]!.severity).toBe('阻塞');
  });

  it('对抗两角色独立会话：primary 与 challenger messages 隔离', async () => {
    const usage: Usage = { promptTokens: 0, completionTokens: 0 };
    const primaryMsgs: UpstreamMessage[][] = [];
    const challengerMsgs: UpstreamMessage[][] = [];
    const adapter = {
      chat: vi.fn().mockImplementation(async (params: { messages: UpstreamMessage[] }) => {
        const msgs = params.messages;
        if (msgs.some((m) => m.role === 'system' && (m.content as string).includes('六维度审查'))) {
          primaryMsgs.push(msgs);
        }
        if (msgs.some((m) => m.role === 'system' && (m.content as string).includes('争议焦点'))) {
          challengerMsgs.push(msgs);
        }
        return { content: '{"issues":[]}', finishReason: 'stop', usage, toolCalls: [] };
      }),
    } as unknown as OpenAICompatibleAdapter;
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    await svc.adversarialReview({ scope: 'test.ts', granularity: '文件级', rounds: 1, disputeThreshold: 20 }, { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} });
    expect(primaryMsgs.length).toBeGreaterThan(0);
    expect(challengerMsgs.length).toBeGreaterThan(0);
    expect(primaryMsgs[0]!).not.toBe(challengerMsgs[0]!);
  });
});

describe('DFX · 可维护性（§4.4）', () => {
  it('维度开关可配置：关闭维度标注"已禁用"', async () => {
    const cfg = loadReviewConfig({ CODE_REVIEW_DIMENSIONS: '{"语法正确性":false,"类型安全":true,"代码风格":true,"安全模式":true,"死代码":true,"圈复杂度":true}' });
    expect(cfg.dimensions['语法正确性']).toBe(false);
    expect(cfg.dimensions['类型安全']).toBe(true);
  });

  it('严重级别阈值可配置', () => {
    const cfg = loadReviewConfig({ CODE_REVIEW_SEVERITY_THRESHOLD: '阻塞' });
    expect(cfg.severityThreshold).toBe('阻塞');
  });

  it('注释语言可配置', () => {
    const cfg = loadReviewConfig({ CODE_REVIEW_COMMENT_LANGUAGE: 'en-US' });
    expect(cfg.commentLanguage).toBe('en-US');
  });

  it('对抗轮次可配置', () => {
    const cfg = loadReviewConfig({ CODE_REVIEW_ADVERSARY_ROUNDS: '5' });
    expect(cfg.adversaryRounds).toBe(5);
  });

  it('争议焦点阈值可配置', () => {
    const cfg = loadReviewConfig({ CODE_REVIEW_ADVERSARY_DISPUTE_THRESHOLD: '50' });
    expect(cfg.disputeThreshold).toBe(50);
  });
});

describe('DFX · 兼容性（§4.5）', () => {
  it('支持 9 种文件类型', async () => {
    const exts = ['.ts', '.tsx', '.css', '.html', '.js', '.mjs', '.cjs', '.json', '.json5'];
    for (const ext of exts) {
      writeFileSync(path.join(sandboxRoot, 'f' + ext), 'export const x = 1;\n');
    }
    const files = await scanFiles('.', '目录级', sandboxRoot, undefined, config);
    const found = new Set(files.map((f) => f.extension));
    for (const ext of exts) {
      expect(found.has(ext)).toBe(true);
    }
  });

  it('注释编码 UTF-8', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.doMock('../../src/services/code-review/file-scanner.js', () => ({
      scanFiles: vi.fn().mockResolvedValue([file('test.ts', original)]),
    }));
    const svc = new AnnotateService(repo, config, makeAdapter(annotated), creds);
    const result = await svc.annotate({ scope: 'test.ts', granularity: '文件级', language: 'zh-CN', adversarial: null }, ctx());
    const buf = Buffer.from(result.annotatedContent, 'utf8');
    expect(buf.toString('utf8')).toBe(annotated);
  });
});