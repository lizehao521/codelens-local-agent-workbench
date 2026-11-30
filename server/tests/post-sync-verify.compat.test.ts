/**
 * post-sync-verify 组件兼容性与回归验证测试（任务 12.3）。
 *
 * 断言：
 *  - reportPath 缺省使用默认路径（不要求调用方显式传入）
 *  - range 缺省默认"全部"
 *  - inputSchema 新增可选参数不破坏既有调用方（向后兼容）
 *  - 同一报告同一范围两次验证结果一致（确定性）
 *  - 验证记录按 verifyId 可查询追溯
 *
 * 完成标准：npx vitest run server/tests/post-sync-verify.compat.test.ts 全部通过；
 * npm run test:acceptance 全量通过（含 typecheck/vitest/krsi/套件地板/C1/工具契约）；
 * npm run typecheck 通过。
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
import type { VerifyRequest, VerifyExecutionContext } from '../src/services/post-sync-verify/types.js';

const SYNC_REPORT = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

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
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-compat-'));
  const repo = new VerifyRepository(db);
  svc = new VerifyService(repo, loadVerifyConfig({}));
  // 写入默认路径的报告
  writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('兼容性与回归验证（任务 12.3）', () => {
  it('reportPath 缺省使用默认路径', async () => {
    // 不传 reportPath，服务层使用 config 默认路径
    const config = loadVerifyConfig({});
    expect(config.reportPath).toBe('codelens-sync-and-status-report.md');
    // 工具 handler 缺省 reportPath 时使用默认
    setPostSyncVerifyService(svc);
    const outcome = await postSyncVerifyTool.handler(
      { range: '全部' },
      {
        sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
        sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
      },
    );
    expect(outcome.ok).toBe(true);
  });

  it('range 缺省默认"全部"', async () => {
    const config = loadVerifyConfig({});
    // config 不含 range，服务层 VerifyRequest.range 由调用方指定
    // 工具 handler 缺省 range 时默认"全部"
    setPostSyncVerifyService(svc);
    const outcome = await postSyncVerifyTool.handler(
      { reportPath: 'codelens-sync-and-status-report.md' },
      {
        sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
        sandboxRoot, signal: new AbortController().signal, reportProgress: () => {},
      },
    );
    expect(outcome.ok).toBe(true);
    const data = outcome.data as { range: string };
    expect(data.range).toBe('全部');
  });

  it('inputSchema 新增可选参数不破坏既有调用方（向后兼容）', () => {
    // inputSchema 的 reportPath 和 range 都是 optional（无 required 数组）
    const schema = postSyncVerifyTool.inputSchema;
    expect(schema.required).toBeUndefined();
    expect(schema.properties).toBeDefined();
    expect(schema.properties!.reportPath).toBeDefined();
    expect(schema.properties!.range).toBeDefined();
    expect(schema.additionalProperties).toBe(false);
  });

  it('同一报告同一范围两次验证结果一致（确定性）', async () => {
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result1 = await svc.verify(request, ctx());
    const result2 = await svc.verify(request, ctx());
    // 范围一致
    expect(result1.range).toBe(result2.range);
    // 已完成记录数一致
    expect(result1.completedRecords.length).toBe(result2.completedRecords.length);
    // 追踪记录数一致
    expect(result1.trackingRecords.length).toBe(result2.trackingRecords.length);
    // 已完成记录编号序列一致
    expect(result1.completedRecords.map((r) => r.编号)).toEqual(result2.completedRecords.map((r) => r.编号));
    // 追踪记录编号序列一致
    expect(result1.trackingRecords.map((r) => r.追踪编号)).toEqual(result2.trackingRecords.map((r) => r.追踪编号));
    // 文档结构一致（去掉时间戳行后比较）
    const stripTime = (doc: string) => doc.replace(/验证时间：.*\n/, '');
    expect(stripTime(result1.document)).toBe(stripTime(result2.document));
  });

  it('验证记录按 verifyId 可查询追溯', async () => {
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result = await svc.verify(request, ctx());
    const repo = new VerifyRepository(db);
    const got = await repo.getRecord(result.verifyId);
    expect(got).not.toBeNull();
    expect(got!.verifyId).toBe(result.verifyId);
    expect(got!.verifiedAt).toBe(result.verifiedAt);
  });

  it('工具属性完整（契约）', () => {
    expect(postSyncVerifyTool.name).toBe('post.sync.verify');
    expect(postSyncVerifyTool.wireName).toBe('post_sync_verify');
    expect(postSyncVerifyTool.displayName).toBe('仓库同步结果验证');
    expect(postSyncVerifyTool.category).toBe('compute');
    expect(postSyncVerifyTool.timeoutMs).toBe(60000);
    expect(postSyncVerifyTool.risk).toBe('low');
    expect(postSyncVerifyTool.approvalMode).toBe('none');
    expect(postSyncVerifyTool.source).toBe('builtin');
    expect(postSyncVerifyTool.idempotent).toBe(true);
    expect(postSyncVerifyTool.maxResultChars).toBe(12000);
    expect(postSyncVerifyTool.enabled()).toBe(true);
  });
});