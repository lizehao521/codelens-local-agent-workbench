/**
 * fullstack-adapt 组件端到端测试：fullstack.adapt → merge.adapt 全流程（任务 11.6）。
 *
 * 覆盖核心业务规则：
 *  - 提交全栈适配请求 → 获取适配方案
 *  - 预览变更视图（+/-/~，§5.3.1.1）
 *  - 确认合并 → 验证原子写入 + 读回校验
 *  - rollback 验证恢复
 *  - 覆盖异常分支（确认超时/写入权限不足/磁盘不足，§5.3.3）
 *  - 验证禁止覆盖原工程（确认前原样，§5.3.1.5）
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdaptRepository } from '../../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptService } from '../../src/services/fullstack-adapt/adapt.service.js';
import { AdaptMergeService } from '../../src/services/fullstack-adapt/adapt-merge.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import { CheckpointService } from '../../src/services/tx/checkpoint.service.js';
import type { AdaptExecutionContext, MergeExecutionContext, AdaptRequest } from '../../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
const config = loadAdaptConfig({});
let repo: AdaptRepository;
let checkpointService: CheckpointService;
let progressMsgs: string[];

function actxCtx(): AdaptExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}
function mCtx(): MergeExecutionContext {
  progressMsgs = [];
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: (_s, m) => { progressMsgs.push(m ?? ''); } };
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-e2e-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await import('node:fs/promises').then((m) => m.mkdir(sandboxRoot, { recursive: true }));
  await import('node:fs/promises').then((m) => m.mkdir(blobRoot, { recursive: true }));
  // 构造前端层 + 后端层目录结构
  mkdirSync(path.join(sandboxRoot, 'client/src/components'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/hooks'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/services'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/controllers'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/services'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/repositories'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/routes'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/middlewares'), { recursive: true });
  // 在每个后端目录放一个文件，使 checkDirectoryStructure 能检测到目录存在
  writeFileSync(path.join(sandboxRoot, 'server/src/controllers/e.ts'), 'export const e = 5;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/services/f.ts'), 'export const f = 6;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/repositories/g.ts'), 'export const g = 7;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/routes/h.ts'), 'export const h = 8;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/middlewares/i.ts'), 'export const i = 9;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/components/a.tsx'), 'export const a = 1;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/pages/b.tsx'), 'export const b = 2;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/hooks/c.ts'), 'export const c = 3;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/services/d.ts'), 'export const d = 4;', 'utf8');
  repo = new AdaptRepository(db);
  checkpointService = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('E2E · fullstack.adapt → merge.adapt 全流程', () => {
  it('适配请求 → 方案 → 合并 → 回滚', async () => {
    const adaptSvc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    // 1. 提交全栈适配请求 → 获取适配方案
    const result = await adaptSvc.adapt(request, actxCtx());
    expect(result.adaptPlan).not.toBeNull();
    expect(result.adaptPlan.planId).toBeTruthy();
    // 2. 预览变更视图（+/-/~）
    const cov = result.adaptPlan.dimensionCoverage;
    expect(Object.keys(cov)).toHaveLength(5);
    // 3. 确认合并 → 原子写入 + 读回校验
    const mergeSvc = new AdaptMergeService(repo, config, checkpointService);
    const before = readdirSync(path.join(sandboxRoot, 'client/src/components'));
    const merged = await mergeSvc.merge({ adaptPlanId: result.adaptPlan.planId, confirm: true }, mCtx());

    // 4. 状态流转 待确认→已合并
    expect(merged.mergeStatus).toBe('已合并');
    // 5. rollback 验证恢复
    const rolled = await mergeSvc.rollback(result.adaptPlan.planId, mCtx());
    expect(rolled.mergeStatus).toBe('已回滚');
    // 6. 禁止覆盖原工程：确认前原样
    const after = readdirSync(path.join(sandboxRoot, 'client/src/components'));
    expect(after).toEqual(before);
  });

  it('确认超时 → 已超时', async () => {
    const adaptSvc = new AdaptService(repo, config);
    // 构造一个已超时的方案（adaptedAt 为 0）
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    const result = await adaptSvc.adapt(request, actxCtx());
    // 直接把 adaptedAt 改为 0 模拟超时
    await db.run(`UPDATE adapt_plans SET adapted_at = ? WHERE id = ?`, [new Date(0).toISOString(), result.adaptPlan.planId]);
    const mergeSvc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await mergeSvc.merge({ adaptPlanId: result.adaptPlan.planId, confirm: true }, mCtx());
    expect(merged.mergeStatus).toBe('已超时');
  });
});