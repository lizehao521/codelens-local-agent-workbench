/**
 * code-review 组件报告持久化仓库单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - saveReport → getReport 往返数据一致
 *  - saveAdversaryRecord → getAdversaryRecord 往返数据一致
 *  - saveAnnotationResult → getAnnotationResult 往返数据一致
 *  - updateAnnotationStatus 更新正确
 *  - getReport 不存在 → 返回 null
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import type { QualityIssue, ReviewReport, AdversaryRecord, AnnotationResult } from '../../src/services/code-review/types.js';

let db: Db;
let repo: ReportRepository;

const ISSUE: QualityIssue = {
  filePath: 'test.ts',
  line: 1,
  dimension: '语法正确性',
  severity: '阻塞',
  description: '语法错误',
  suggestion: '修复',
};

const REPORT: ReviewReport = {
  reportId: 'rpt-1',
  scope: 'test.ts',
  granularity: '文件级',
  reviewedAt: '2026-01-01T00:00:00.000Z',
  issues: [ISSUE],
  dimensionCoverage: {
    语法正确性: [ISSUE],
    类型安全: '通过',
    代码风格: '通过',
    安全模式: '通过',
    死代码: '通过',
    圈复杂度: '通过',
  },
};

const RECORD: AdversaryRecord = {
  enabled: true,
  roundLimit: 3,
  actualRounds: 2,
  converged: false,
  degraded: true,
  disputes: [{ filePath: 'a.ts', line: 1, challenger: '对抗审查员', reason: 'r', associatedItem: 'i' }],
  verdicts: [{ disputeId: 'd1', outcome: '维持', decidedAt: '2026-01-01T00:00:00.000Z' }],
};

const ANNOT: AnnotationResult = {
  resultId: 'ann-1',
  originalPath: 'test.ts',
  annotatedContent: '// 注释\nexport const x = 1;\n',
  diff: '@@',
  annotationCount: 1,
  status: '待确认',
  confirmedBy: '2026-01-01T00:00:00.000Z',
  uninferrableLines: [2],
};

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  repo = new ReportRepository(db);
});

afterEach(() => {
  db.close();
});

describe('ReportRepository · saveReport / getReport', () => {
  it('save→get 往返数据一致', async () => {
    const id = await repo.saveReport(REPORT);
    expect(id).toBe(REPORT.reportId);
    const got = await repo.getReport(REPORT.reportId);
    expect(got).not.toBeNull();
    expect(got!.reportId).toBe(REPORT.reportId);
    expect(got!.scope).toBe(REPORT.scope);
    expect(got!.granularity).toBe(REPORT.granularity);
    expect(got!.reviewedAt).toBe(REPORT.reviewedAt);
    expect(got!.issues).toHaveLength(1);
    expect(got!.issues[0]!.description).toBe('语法错误');
    expect(got!.dimensionCoverage['语法正确性']).toEqual([ISSUE]);
  });

  it('getReport 不存在 → 返回 null', async () => {
    const got = await repo.getReport('nonexistent');
    expect(got).toBeNull();
  });
});

describe('ReportRepository · saveAdversaryRecord / getAdversaryRecord', () => {
  it('save→get 往返数据一致，回写 adversary_record_id', async () => {
    await repo.saveReport(REPORT);
    await repo.saveAdversaryRecord(RECORD, REPORT.reportId);
    const got = await repo.getAdversaryRecord(REPORT.reportId);
    expect(got).not.toBeNull();
    expect(got!.enabled).toBe(true);
    expect(got!.roundLimit).toBe(3);
    expect(got!.actualRounds).toBe(2);
    expect(got!.converged).toBe(false);
    expect(got!.degraded).toBe(true);
    expect(got!.disputes).toHaveLength(1);
    expect(got!.verdicts).toHaveLength(1);
    expect(got!.verdicts[0]!.outcome).toBe('维持');
  });
});

describe('ReportRepository · saveAnnotationResult / getAnnotationResult', () => {
  it('save→get 往返数据一致', async () => {
    const id = await repo.saveAnnotationResult(ANNOT);
    expect(id).toBe(ANNOT.resultId);
    const got = await repo.getAnnotationResult(ANNOT.resultId);
    expect(got).not.toBeNull();
    expect(got!.resultId).toBe(ANNOT.resultId);
    expect(got!.originalPath).toBe(ANNOT.originalPath);
    expect(got!.annotatedContent).toBe(ANNOT.annotatedContent);
    expect(got!.annotationCount).toBe(1);
    expect(got!.status).toBe('待确认');
    expect(got!.uninferrableLines).toEqual([2]);
  });
});

describe('ReportRepository · updateAnnotationStatus', () => {
  it('更新状态正确', async () => {
    await repo.saveAnnotationResult(ANNOT);
    await repo.updateAnnotationStatus(ANNOT.resultId, '已合并');
    const got = await repo.getAnnotationResult(ANNOT.resultId);
    expect(got!.status).toBe('已合并');
    await repo.updateAnnotationStatus(ANNOT.resultId, '已回滚');
    const got2 = await repo.getAnnotationResult(ANNOT.resultId);
    expect(got2!.status).toBe('已回滚');
  });
});