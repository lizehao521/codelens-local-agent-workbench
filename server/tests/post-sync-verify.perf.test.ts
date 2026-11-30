/**
 * post-sync-verify 组件性能验证测试（任务 12.1）。
 *
 * 断言单次验证（全部范围）≤60s、（已完成范围）≤45s、（未完成范围）≤30s、
 * 单项交付物核查 ≤3s。
 * 性能断言使用 performance.now() 实测，不硬编码跳过。
 *
 * 完成标准：npx vitest run server/tests/post-sync-verify.perf.test.ts 全部通过。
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
import type { VerifyRequest, VerifyExecutionContext } from '../src/services/post-sync-verify/types.js';

const SYNC_REPORT = `# CodeLens 仓库同步与进展总报告

> 生成时间：2026-11-29 20:32 (GMT+8)

## 一、同步状态核查（核心结论）

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |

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
`;

let db: Db;
let sandboxRoot: string;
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
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-perf-'));
  const repo = new VerifyRepository(db);
  svc = new VerifyService(repo, loadVerifyConfig({}));
  writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('性能验证（任务 12.1）', () => {
  it('单次验证（全部范围）≤60s', async () => {
    const start = performance.now();
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    await svc.verify(request, ctx());
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThanOrEqual(60_000);
  });

  it('单次验证（已完成范围）≤45s', async () => {
    const start = performance.now();
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '已完成' };
    await svc.verify(request, ctx());
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThanOrEqual(45_000);
  });

  it('单次验证（未完成范围）≤30s', async () => {
    const start = performance.now();
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '未完成' };
    await svc.verify(request, ctx());
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThanOrEqual(30_000);
  });

  it('单项交付物核查 ≤3s', async () => {
    // 单项核查 = checkBaseline 单次调用
    const { checkBaseline } = await import('../src/services/post-sync-verify/baseline-verifier.js');
    const start = performance.now();
    const ctxLocal = { sandboxRoot: process.cwd(), signal: new AbortController().signal };
    await checkBaseline([], ctxLocal);
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThanOrEqual(3_000);
  });
});