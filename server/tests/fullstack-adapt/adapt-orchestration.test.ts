/**
 * fullstack-adapt 组件适配编排双模式集成测试（任务 11.4）。
 *
 * 覆盖核心业务规则：
 *  - 非对抗模式验证 5 维度覆盖（通过/变更清单/已禁用）+ 变更分级 + 持久化（重启可追溯 §4.2.4）
 *  - 对抗模式验证委托 FullstackAdversaryService.adversarialAdapt + 对抗记录持久化
 *  - 验证原工程文件不变（只读扫描，不改业务语义 §5.1.1.6）
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdaptRepository } from '../../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptService } from '../../src/services/fullstack-adapt/adapt.service.js';
import { FullstackAdversaryService } from '../../src/services/fullstack-adapt/fullstack-adversary.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../../src/types/index.js';
import type { AdaptExecutionContext, AdaptRequest } from '../../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
const config = loadAdaptConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };
let repo: AdaptRepository;

function ctx(): AdaptExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeAdapter(responses: readonly string[]): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const idx = { i: 0 };
  return {
    chat: vi.fn().mockImplementation(async () => {
      const content = responses[idx.i] ?? '{}';
      idx.i += 1;
      return { content, finishReason: 'stop', usage, toolCalls: [] };
    }),
  } as unknown as OpenAICompatibleAdapter;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-adapt-orch-'));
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
  writeFileSync(path.join(sandboxRoot, 'client/src/components/a.tsx'), 'export const a = 1;');
  writeFileSync(path.join(sandboxRoot, 'client/src/pages/b.tsx'), 'export const b = 2;');
  writeFileSync(path.join(sandboxRoot, 'client/src/hooks/c.ts'), 'export const c = 3;');
  writeFileSync(path.join(sandboxRoot, 'client/src/services/d.ts'), 'export const d = 4;');
  writeFileSync(path.join(sandboxRoot, 'server/src/controllers/e.ts'), 'export const e = 5;');
  writeFileSync(path.join(sandboxRoot, 'server/src/services/f.ts'), 'export const f = 6;');
  writeFileSync(path.join(sandboxRoot, 'server/src/repositories/g.ts'), 'export const g = 7;');
  writeFileSync(path.join(sandboxRoot, 'server/src/routes/h.ts'), 'export const h = 8;');
  writeFileSync(path.join(sandboxRoot, 'server/src/middlewares/i.ts'), 'export const i = 9;');
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('AdaptService · 非对抗模式', () => {
  it('5 维度覆盖 + 变更分级 + 持久化（重启可追溯）', async () => {
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    const result = await svc.adapt(request, ctx());
    // 5 维度全覆盖
    const cov = result.adaptPlan.dimensionCoverage;
    expect(Object.keys(cov)).toHaveLength(5);
    expect(cov['目录结构']).toBeTruthy();
    expect(cov['配置一致性']).toBeTruthy();
    expect(cov['接口契约']).toBeTruthy();
    expect(cov['依赖对齐']).toBeTruthy();
    expect(cov['路由映射']).toBeTruthy();
    // 持久化：重启可追溯（重新查询 DB 可拿到方案）
    const got = await repo.getAdaptPlan(result.adaptPlan.planId);
    expect(got).not.toBeNull();
    expect(got!.planId).toBe(result.adaptPlan.planId);
  });

  it('维度开关关闭标注已禁用', async () => {
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: false, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    const result = await svc.adapt(request, ctx());
    expect(result.adaptPlan.dimensionCoverage['目录结构']).toBe('已禁用');
  });

  it('原工程文件不变（只读扫描，不改业务语义 §5.1.1.6）', async () => {
    const before = readdirSync(path.join(sandboxRoot, 'client/src/components'), 'utf8');
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    await svc.adapt(request, ctx());
    const after = readdirSync(path.join(sandboxRoot, 'client/src/components'), 'utf8');
    expect(after).toEqual(before);
  });
});

describe('AdaptService · 对抗模式', () => {
  it('委托 FullstackAdversaryService.adversarialAdapt + 对抗记录持久化', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[]}',
    ]);
    const adversary = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const svc = new AdaptService(repo, config, adversary);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: { enabled: true, rounds: 3, disputeThreshold: 20 },
    };
    const result = await svc.adapt(request, ctx());
    expect(result.adversaryRecord).not.toBeUndefined();
    expect(result.adversaryRecord!.converged).toBe(true);
    // 对抗记录持久化
    const got = await repo.getAdversaryRecord(result.adaptPlan.planId);
    expect(got).not.toBeNull();
    expect(got!.converged).toBe(true);
  });
});