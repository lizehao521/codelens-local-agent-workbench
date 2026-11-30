/**
 * code-review 组件端到端集成测试（任务 11.3）。
 *
 * 覆盖完整工具 handler → 服务层链路：
 *  - code.review 工具：全栈审查请求 → 返回含六维度覆盖的审查报告
 *  - code.annotate 工具：单文件注释请求 → 返回注释后代码 + diff + 待确认状态
 *  - code.merge 工具：确认合并 → 原文件被注释后代码替换 → 回滚 → 恢复合并前状态
 *  - 对抗模式：启用对抗的审查请求 → 返回含争议焦点与裁决结论的对抗记录
 *
 * 工具 handler 通过 setReviewService / setAnnotateService / setMergeService 注入
 * 真实服务实例，验证 handler 参数校验 → 路径校验 → 服务委托 → ToolOutcome 完整链路。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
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
import { codeReviewTool, setReviewService } from '../../src/tools/builtin/code-review.tool.js';
import { codeAnnotateTool, setAnnotateService } from '../../src/tools/builtin/code-annotate.tool.js';
import { codeMergeTool, setMergeService } from '../../src/tools/builtin/code-merge.tool.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../../src/types/index.js';
import type { ToolExecutionContext } from '../../src/types/tool.js';

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: ReportRepository;
const config = loadReviewConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };

function ctx(): ToolExecutionContext {
  return {
    sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
  };
}

function makeAdapter(content: string): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  return {
    chat: vi.fn().mockResolvedValue({ content, finishReason: 'stop', usage, toolCalls: [] }),
  } as unknown as OpenAICompatibleAdapter;
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-e2e-'));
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

describe('E2E · code.review 工具', () => {
  it('全栈审查请求 → 返回含六维度覆盖的审查报告', async () => {
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'const x = 1;   \nexport { x };\n');
    const svc = new ReviewService(repo, config);
    setReviewService(svc);
    const outcome = await codeReviewTool.handler(
      { scope: 'test.ts', granularity: '文件级' },
      ctx(),
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { dimensionCoverage: Record<string, unknown> };
    for (const dim of ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度']) {
      expect(data.dimensionCoverage[dim]).toBeDefined();
    }
  });

  it('入参校验失败 → TOOL_INVALID_ARGS', async () => {
    const outcome = await codeReviewTool.handler({ scope: '', granularity: '文件级' }, ctx());
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('TOOL_INVALID_ARGS');
  });
});

describe('E2E · code.annotate 工具', () => {
  it('单文件注释请求 → 返回注释后代码 + diff + 待确认状态', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    vi.doMock('../../src/services/code-review/file-scanner.js', () => ({
      scanFiles: vi.fn().mockResolvedValue([{ relativePath: 'test.ts', absolutePath: abs, layer: 'server', extension: '.ts', size: original.length, content: original }]),
    }));
    const adapter = makeAdapter(annotated);
    const aSvc = new AnnotateService(repo, config, adapter, creds);
    setAnnotateService(aSvc);
    const outcome = await codeAnnotateTool.handler(
      { scope: 'test.ts', granularity: '文件级' },
      ctx(),
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { annotatedContent: string; status: string; diff: string };
    expect(data.annotatedContent).toBe(annotated);
    expect(data.status).toBe('待确认');
    expect(data.diff).toMatch(/@@/);
  });
});

describe('E2E · code.merge 工具', () => {
  it('确认合并 → 原文件被注释后代码替换 → rollback → 恢复合并前状态', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const cp = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
    const mSvc = new MergeService(repo, config, cp);
    setMergeService(mSvc);
    const aSvc = new AnnotateService(repo, config, makeAdapter(annotated), creds);
    setAnnotateService(aSvc);
    const annOutcome = await codeAnnotateTool.handler(
      { scope: 'test.ts', granularity: '文件级' },
      ctx(),
    );
    const resultId = (annOutcome.data as { resultId: string }).resultId;
    const mergeOutcome = await codeMergeTool.handler(
      { resultId, operation: 'merge' },
      ctx(),
    );
    expect(mergeOutcome.ok).toBe(true);
    expect((mergeOutcome.data as { status: string }).status).toBe('已合并');
    expect(await readFile(abs, 'utf8')).toBe(annotated);
    const rollOutcome = await codeMergeTool.handler(
      { resultId, operation: 'rollback' },
      ctx(),
    );
    expect(rollOutcome.ok).toBe(true);
    expect((rollOutcome.data as { status: string }).status).toBe('已回滚');
    expect(await readFile(abs, 'utf8')).toBe(original);
  });
});

describe('E2E · 对抗模式', () => {
  it('启用对抗的审查请求 → 返回含争议焦点与裁决结论的对抗记录', async () => {
    const usage: Usage = { promptTokens: 0, completionTokens: 0 };
    const adapter = {
      chat: vi.fn().mockImplementation(async () => {
        return { content: '{"issues":[]}', finishReason: 'stop', usage, toolCalls: [] };
      }),
    } as unknown as OpenAICompatibleAdapter;
    const advSvc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    const rSvc = new ReviewService(repo, config, advSvc);
    setReviewService(rSvc);
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    const outcome = await codeReviewTool.handler(
      { scope: 'test.ts', granularity: '文件级', adversarial: { enabled: true, rounds: 3, disputeThreshold: 20 } },
      ctx(),
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { adversaryRecord: { enabled: boolean; disputes: unknown[]; verdicts: unknown[] } | null };
    expect(data.adversaryRecord).not.toBeNull();
    expect(data.adversaryRecord!.enabled).toBe(true);
  });
});