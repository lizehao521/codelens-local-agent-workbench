/**
 * code-review 组件审查编排服务单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - 非对抗模式返回六维度覆盖报告
 *  - 维度开关关闭标注"已禁用"
 *  - 严重级别阈值过滤
 *  - 对抗模式返回含 AdversaryRecord 的结果
 *  - 入参校验失败抛 AppError
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import { ReviewService } from '../../src/services/code-review/review.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { AdversaryService } from '../../src/services/code-review/adversary.service.js';
import type { ReviewRequest, ReviewExecutionContext, ReviewDimension } from '../../src/services/code-review/types.js';

let db: Db;
let sandboxRoot: string;
let repo: ReportRepository;
const config = loadReviewConfig({});

function ctx(): ReviewExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function allDims(): Record<ReviewDimension, boolean> {
  return { 语法正确性: true, 类型安全: true, 代码风格: true, 安全模式: true, 死代码: true, 圈复杂度: true };
}

const DIMENSIONS: readonly ReviewDimension[] = ['语法正确性', '类型安全', '代码风格', '安全模式', '死代码', '圈复杂度'];

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-review-'));
  repo = new ReportRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('ReviewService · 非对抗模式', () => {
  it('单文件审查返回六维度覆盖报告', async () => {
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'const x = 1;   \nexport { x };\n');
    const svc = new ReviewService(repo, config);
    const req: ReviewRequest = {
      scope: 'test.ts', granularity: '文件级',
      dimensions: allDims(), severityThreshold: '建议', adversarial: null,
    };
    const result = await svc.review(req, ctx());
    for (const d of DIMENSIONS) {
      expect(result.report.dimensionCoverage[d]).toBeDefined();
    }
    expect(result.adversaryRecord).toBeUndefined();
  });

  it('维度开关关闭标注"已禁用"', async () => {
    writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
    const svc = new ReviewService(repo, config);
    const dims = allDims();
    dims['语法正确性'] = false;
    const req: ReviewRequest = {
      scope: 'test.ts', granularity: '文件级',
      dimensions: dims, severityThreshold: '建议', adversarial: null,
    };
    const result = await svc.review(req, ctx());
    expect(result.report.dimensionCoverage['语法正确性']).toBe('已禁用');
  });

  it('严重级别阈值过滤：低于 threshold 的问题不纳入报告', async () => {
    writeFileSync(path.join(sandboxRoot, 'bad.ts'), 'const x = ;   \n');
    const svc = new ReviewService(repo, config);
    const req: ReviewRequest = {
      scope: 'bad.ts', granularity: '文件级',
      dimensions: allDims(), severityThreshold: '阻塞', adversarial: null,
    };
    const result = await svc.review(req, ctx());
    expect(result.report.issues.length).toBeGreaterThan(0);
    for (const issue of result.report.issues) {
      expect(issue.severity).toBe('阻塞');
    }
  });
});

describe('ReviewService · 对抗模式', () => {
  it('返回含 AdversaryRecord 的结果', async () => {
    const fakeAdv = {
      adversarialReview: vi.fn().mockResolvedValue({
        report: {
          reportId: 'adv-1', scope: 'test.ts', granularity: '文件级',
          reviewedAt: new Date().toISOString(), issues: [],
          dimensionCoverage: { 语法正确性: '通过', 类型安全: '通过', 代码风格: '通过', 安全模式: '通过', 死代码: '通过', 圈复杂度: '通过' },
        },
        record: { enabled: true, roundLimit: 3, actualRounds: 1, converged: true, degraded: false, disputes: [], verdicts: [] },
      }),
    } as unknown as AdversaryService;
    const svc = new ReviewService(repo, config, fakeAdv);
    const req: ReviewRequest = {
      scope: 'test.ts', granularity: '文件级',
      dimensions: allDims(), severityThreshold: '建议',
      adversarial: { enabled: true, rounds: 3, disputeThreshold: 20 },
    };
    const result = await svc.review(req, ctx());
    expect(result.adversaryRecord).toBeDefined();
    expect(result.adversaryRecord!.converged).toBe(true);
    expect(fakeAdv.adversarialReview).toHaveBeenCalledTimes(1);
  });
});

describe('ReviewService · 入参校验', () => {
  it('缺少 scope → 抛 AppError 含 TOOL_INVALID_ARGS', async () => {
    const svc = new ReviewService(repo, config);
    const req = { scope: '', granularity: '文件级', dimensions: allDims(), severityThreshold: '建议', adversarial: null };
    await expect(svc.review(req as ReviewRequest, ctx())).rejects.toThrow('TOOL_INVALID_ARGS');
  });
});