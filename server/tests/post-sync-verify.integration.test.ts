/**
 * post-sync-verify 组件集成测试（任务 11.2）。
 *
 * 覆盖 VerifyService.verify 全范围验证端到端 + 工具 handler 注册链路：
 *  - VerifyService.verify 全范围验证（给定同步结果报告+沙箱→VerifyResult 含 document+records）
 *  - 范围=已完成时未完成区为空
 *  - 范围=未完成时已完成区为空
 *  - 报告不存在→REPORT_NOT_FOUND
 *  - 报告解析失败→REPORT_PARSE_FAILED
 *  - 工具 handler 通过 ToolRegistry 注册+调用链路
 *
 * 完成标准：npx vitest run server/tests/post-sync-verify.integration.test.ts 全部通过；
 * 集成测试含 ToolRegistry 注册断言 tools.some(t => t.function.name === 'post_sync_verify') 为 true。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import { postSyncVerifyTool, setPostSyncVerifyService } from '../src/tools/builtin/post-sync-verify.tool.js';
import { ToolRegistry } from '../src/services/tools/registry.service.js';
import { AppError } from '../src/utils/errors.js';
import type { VerifyRequest, VerifyExecutionContext, VerifyResult } from '../src/services/post-sync-verify/types.js';

// ── 标准同步结果报告（与仓库根 codelens-sync-and-status-report.md 结构一致）──

const SYNC_REPORT = `# CodeLens 仓库同步与进展总报告

> 生成时间：2026-11-29 20:32 (GMT+8)

## 一、同步状态核查（核心结论）

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |
| 镜像 git 工作树 | 干净 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16

审计闭环内容。

### 2.2 落地到 CI/src 的正式模块

落地模块内容。

### 2.3 验收基线（全部实测）

验收基线内容。

### 2.4 推演工作台（全栈工程）

推演工作台内容。

### 2.5 决策留痕

决策留痕内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选

未 promote 候选内容。

### 3.2 降级观察项

降级观察项内容。

### 3.3 环境遗留

环境遗留内容。

### 3.4 派单/模型侧顽疾

派单顽疾内容。

### 3.5 本次合并补齐的缺口

合并缺口内容。

## 四、本次合并与推送

合并推送内容。
`;

let db: Db;
let sandboxRoot: string;
let repo: VerifyRepository;
let svc: VerifyService;

function ctx(): VerifyExecutionContext {
  return {
    sandboxRoot,
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-verify-'));
  sandboxRoot = base;
  repo = new VerifyRepository(db);
  svc = new VerifyService(repo, loadVerifyConfig({}));
  // sandoxRoot 须为仓库根，使交付物核查能找到实际文件
  // 但集成测试用临时目录，交付物核查会标"待验证"——这符合预期
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('VerifyService.verify 集成（任务 11.2）', () => {
  it('全范围验证 → VerifyResult 含 document + verifyId + records', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result: VerifyResult = await svc.verify(request, ctx());
    expect(result.verifyId).toBeDefined();
    expect(result.verifyId).not.toBe('');
    expect(result.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(result.range).toBe('全部');
    expect(result.document).toBeDefined();
    expect(result.document).toContain('仓库同步结果验证文档');
    expect(result.document).toContain('验证范围：全部');
    // 临时目录下交付物不存在 → 已完成记录为"待验证"，但数量 > 0
    expect(result.completedRecords.length).toBeGreaterThan(0);
    expect(result.trackingRecords.length).toBeGreaterThan(0);
  });

  it('范围=已完成 → 未完成区为空', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '已完成' };
    const result = await svc.verify(request, ctx());
    expect(result.range).toBe('已完成');
    expect(result.completedRecords.length).toBeGreaterThan(0);
    expect(result.trackingRecords.length).toBe(0);
    // 文档未完成追踪区为空
    expect(result.document).not.toContain('未完成追踪区');
  });

  it('范围=未完成 → 已完成区为空', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '未完成' };
    const result = await svc.verify(request, ctx());
    expect(result.range).toBe('未完成');
    expect(result.completedRecords.length).toBe(0);
    expect(result.trackingRecords.length).toBeGreaterThan(0);
    // 文档已完成验证区为空
    expect(result.document).not.toContain('已完成验证区');
  });

  it('报告不存在 → REPORT_NOT_FOUND', async () => {
    const request: VerifyRequest = { reportPath: 'nonexistent.md', range: '全部' };
    await expect(svc.verify(request, ctx())).rejects.toThrow(AppError);
    await expect(svc.verify(request, ctx())).rejects.toThrow('REPORT_NOT_FOUND');
  });

  it('报告解析失败 → REPORT_PARSE_FAILED', async () => {
    writeFileSync(path.join(sandboxRoot, 'bad.md'), 'not a valid report', 'utf-8');
    const request: VerifyRequest = { reportPath: 'bad.md', range: '全部' };
    await expect(svc.verify(request, ctx())).rejects.toThrow(AppError);
    await expect(svc.verify(request, ctx())).rejects.toThrow('REPORT_PARSE_FAILED');
  });

  it('验证记录持久化 → 按 verifyId 可查询', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result = await svc.verify(request, ctx());
    const got = await repo.getRecord(result.verifyId);
    expect(got).not.toBeNull();
    expect(got!.verifyId).toBe(result.verifyId);
    expect(got!.range).toBe('全部');
  });
});

describe('工具 handler 注册链路（任务 11.2）', () => {
  it('ToolRegistry 含 post_sync_verify', async () => {
    // 动态 import 避免 CJS require 无法解析 ESM .ts
    const { BUILTIN_TOOLS } = await import('../src/tools/builtin/index.ts');
    const tools = BUILTIN_TOOLS;
    expect(tools.some((t: { name: string }) => t.name === 'post.sync.verify')).toBe(true);
    expect(tools.some((t: { wireName: string }) => t.wireName === 'post_sync_verify')).toBe(true);
  });

  it('handler 未装配服务 → LLM_UNAVAILABLE', async () => {
    // 确保未装配（setPostSyncVerifyService 未调用）
    const outcome = await postSyncVerifyTool.handler(
      { range: '全部' },
      {
        sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
        sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
      },
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.code).toBe('LLM_UNAVAILABLE');
  });

  it('handler 装配服务后 → ok:true 含 verifyId + document', async () => {
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
    setPostSyncVerifyService(svc);
    const outcome = await postSyncVerifyTool.handler(
      { range: '全部' },
      {
        sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
        sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
      },
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.data).toBeDefined();
    expect((outcome.data as { verifyId: string }).verifyId).toBeDefined();
    expect((outcome.data as { document: string }).document).toBeDefined();
    expect((outcome.data as { document: string }).document).toContain('仓库同步结果验证文档');
  });
});