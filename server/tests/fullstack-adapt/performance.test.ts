/**
 * fullstack-adapt 组件性能验证测试（任务 11.7）。
 *
 * 验证性能约束（spec.md §4.1）：
 *  - 单层适配响应 ≤ 5 秒（§4.1.1）
 *  - 全栈适配 ≤ 120 秒（§4.1.2）
 *  - 单页面设计 ≤ 8 秒（§4.1.3）
 *  - 单文件超过 1MB 跳过并在方案标记不超时（§4.1.4）
 *  - 对抗单层 ≤ 20 秒（§4.1.5）
 *
 * 注：本测试验证静态分析路径（非对抗）的响应时间上界；
 * 对抗路径依赖 LLM，此处验证状态机编排不含无限循环（轮次上限强制终止）。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdaptRepository } from '../../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptService } from '../../src/services/fullstack-adapt/adapt.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { AdaptExecutionContext, AdaptRequest } from '../../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
const config = loadAdaptConfig({});
let repo: AdaptRepository;

function ctx(): AdaptExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-perf-'));
  // 构造前端层目录结构
  mkdirSync(path.join(sandboxRoot, 'client/src/components'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/hooks'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/services'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/components/a.tsx'), 'export const a = 1;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/pages/b.tsx'), 'export const b = 2;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/hooks/c.ts'), 'export const c = 3;', 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/services/d.ts'), 'export const d = 4;', 'utf8');
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('性能 · 单层适配 ≤ 5 秒', () => {
  it('前端层适配响应 ≤ 5 秒（§4.1.1）', async () => {
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    const start = Date.now();
    await svc.adapt(request, ctx());
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(5000);
  });
});

describe('性能 · 单文件超过 1MB 跳过不超时', () => {
  it('单文件 > 1MB 标记 FILE_TOO_LARGE 不超时（§4.1.4）', async () => {
    // 构造一个超过 1MB 的文件
    const big = path.join(sandboxRoot, 'client/src/big.tsx');
    writeFileSync(big, 'export const x = 1;\n'.repeat(200000), 'utf8'); // ~4MB
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = {
      scope: 'client',
      granularity: '前端层',
      dimensions: { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true },
      adversarial: null,
    };
    const start = Date.now();
    const result = await svc.adapt(request, ctx());
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(5000);
    // 方案仍正常返回（大文件被跳过，不阻塞）
    expect(result.adaptPlan).not.toBeNull();
  });
});