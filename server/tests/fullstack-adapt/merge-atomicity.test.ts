/**
 * fullstack-adapt 组件适配合并原子写入与回滚单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - 写入失败验证原工程保持写入前状态（无部分变更写入，§5.3.1.3）
 *  - 成功写入验证读回校验（内容 + sha256）
 *  - rollback 验证工程恢复至合并前状态（§5.3.1.4）
 *  - 状态流转 待确认→已合并/已回滚/已超时
 *  - 确认超时 30 分钟标记已超时（§5.3.3.3）
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdaptRepository } from '../../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptMergeService } from '../../src/services/fullstack-adapt/adapt-merge.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import { CheckpointService } from '../../src/services/tx/checkpoint.service.js';
import type { AdaptPlan, AdaptChange, MergeExecutionContext } from '../../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: AdaptRepository;
const config = loadAdaptConfig({});
let checkpointService: CheckpointService;

function ctx(): MergeExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

/** 构造一个含变更条目的适配方案（collectWriteEntries 从中展平写入条目）。 */
function makePlan(planId: string, scope: string, adaptedAt: string, changes: AdaptChange[]): AdaptPlan {
  return {
    planId,
    scope,
    granularity: '前端层',
    adaptedAt,
    dimensionCoverage: {
      目录结构: changes.length > 0 ? changes : '通过',
      配置一致性: '通过',
      接口契约: '通过',
      依赖对齐: '通过',
      路由映射: '通过',
    },
    status: '待确认',
  };
}

/** 构造一个变更条目。 */
function change(filePath: string): AdaptChange {
  return { filePath, line: 1, dimension: '目录结构', level: '必要', description: '适配变更内容', changeType: '新增' };
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-merge-adapt-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  mkdirSync(sandboxRoot, { recursive: true });
  mkdirSync(blobRoot, { recursive: true });
  // 构造前端层目录 + 源文件（供 checkpoint 捕获与写入）
  mkdirSync(path.join(sandboxRoot, 'client/src'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/test.tsx'), 'original', 'utf8');
  repo = new AdaptRepository(db);
  checkpointService = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('AdaptMergeService · merge 成功', () => {
  it('merge 后 status=已合并，读回校验通过', async () => {
    const plan = makePlan('p-1', 'client/src/test.tsx', new Date().toISOString(), [change('client/src/test.tsx')]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已合并');
    // 读回校验：文件内容已写入
    const written = await readFile(path.join(sandboxRoot, 'client/src/test.tsx'), 'utf8');
    expect(written).toBe('适配变更内容');
  });
});

describe('AdaptMergeService · rollback', () => {
  it('rollback 恢复合并前状态，status=已回滚', async () => {
    const plan = makePlan('p-2', 'client/src/test.tsx', new Date().toISOString(), [change('client/src/test.tsx')]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    const rolled = await svc.rollback(plan.planId, ctx());
    expect(rolled.mergeStatus).toBe('已回滚');
    // 回滚后恢复原始内容
    const restored = await readFile(path.join(sandboxRoot, 'client/src/test.tsx'), 'utf8');
    expect(restored).toBe('original');
  });
});

describe('AdaptMergeService · 确认超时', () => {
  it('超过 confirmTimeoutMs → status=已超时', async () => {
    const old = new Date(0).toISOString();
    const plan = makePlan('p-3', 'client/src/test.tsx', old, [change('client/src/test.tsx')]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已超时');
  });
});

describe('AdaptMergeService · 写入失败已回滚', () => {
  it('写入失败 → status=已回滚，原工程保持写入前状态', async () => {
    // 变更条目指向不存在的目录 → writeFile ENOENT → 已回滚
    const plan = makePlan('p-4', 'client/src/test.tsx', new Date().toISOString(), [change('client/src/nonexistent/test.tsx')]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已回滚');
    // 原工程文件保持写入前状态
    const original = await readFile(path.join(sandboxRoot, 'client/src/test.tsx'), 'utf8');
    expect(original).toBe('original');
  });
});

describe('AdaptMergeService · 状态校验', () => {
  it('非待确认状态 merge → 抛 INVALID_STATE', async () => {
    const plan = makePlan('p-5', 'client/src/test.tsx', new Date().toISOString(), [change('client/src/test.tsx')]);
    plan.status = '已合并';
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    await expect(svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx())).rejects.toThrow('INVALID_STATE');
  });

  it('不存在的 planId → 抛 NOT_FOUND', async () => {
    const svc = new AdaptMergeService(repo, config, checkpointService);
    await expect(svc.merge({ adaptPlanId: 'nonexistent', confirm: true }, ctx())).rejects.toThrow('NOT_FOUND');
  });
});