/**
 * code-review 组件审查报告持久化仓库。
 *
 * 基于现有 SQLite 连接层（Db），操作 review_reports / annotation_results /
 * adversary_records 3 张表。JSON 列（issues / dimension_coverage / disputes /
 * verdicts / uninferrable_lines）在仓储层序列化/反序列化。
 *
 * 方法签名与 design.md §2.2.2.8 一致；底层 Db 为同步（node:sqlite），
 * 方法声明 async 以匹配接口契约。
 */

import { randomUUID } from 'node:crypto';
import type { Db } from '../../repositories/db.js';
import type {
  AdversaryRecord,
  AnnotationResult,
  AnnotationStatus,
  Dispute,
  QualityIssue,
  ReviewDimensionCoverage,
  ReviewReport,
  Verdict,
} from './types.js';

// ── 行类型（DB 列 → 领域对象的中间表示）──

interface ReviewReportRow {
  id: string;
  scope: string;
  granularity: string;
  reviewed_at: string;
  issues: string;
  dimension_coverage: string;
  adversary_record_id: string | null;
}

interface AnnotationResultRow {
  id: string;
  original_path: string;
  annotated_content: string;
  diff: string;
  annotation_count: number;
  status: string;
  confirmed_by: string | null;
  uninferrable_lines: string;
}

interface AdversaryRecordRow {
  id: string;
  report_id: string;
  enabled: number;
  round_limit: number;
  actual_rounds: number;
  converged: number;
  degraded: number;
  disputes: string;
  verdicts: string;
}

export class ReportRepository {
  constructor(private readonly db: Db) {}

  /** 写入 review_reports 表，返回 reportId。 */
  async saveReport(report: ReviewReport): Promise<string> {
    this.db.run(
      `INSERT INTO review_reports
         (id, scope, granularity, reviewed_at, issues, dimension_coverage, adversary_record_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        report.reportId,
        report.scope,
        report.granularity,
        report.reviewedAt,
        JSON.stringify(report.issues),
        JSON.stringify(report.dimensionCoverage),
        null,
      ],
    );
    return report.reportId;
  }

  /** 按 id 查询，反序列化 issues / dimension_coverage JSON。 */
  async getReport(reportId: string): Promise<ReviewReport | null> {
    const row = this.db.get<ReviewReportRow>(`SELECT * FROM review_reports WHERE id = ?`, [reportId]);
    if (!row) return null;
    return {
      reportId: row.id,
      scope: row.scope,
      granularity: row.granularity,
      reviewedAt: row.reviewed_at,
      issues: JSON.parse(row.issues) as QualityIssue[],
      dimensionCoverage: JSON.parse(row.dimension_coverage) as ReviewDimensionCoverage,
    };
  }

  /** 写入 adversary_records 表，并回写 review_reports.adversary_record_id（原子事务）。 */
  async saveAdversaryRecord(record: AdversaryRecord, reportId: string): Promise<void> {
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO adversary_records
           (id, report_id, enabled, round_limit, actual_rounds, converged, degraded, disputes, verdicts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          reportId,
          record.enabled ? 1 : 0,
          record.roundLimit,
          record.actualRounds,
          record.converged ? 1 : 0,
          record.degraded ? 1 : 0,
          JSON.stringify(record.disputes),
          JSON.stringify(record.verdicts),
        ],
      );
      this.db.run(`UPDATE review_reports SET adversary_record_id = ? WHERE id = ?`, [id, reportId]);
    });
  }

  /** 按 report_id 查询对抗记录，反序列化 disputes / verdicts JSON。 */
  async getAdversaryRecord(reportId: string): Promise<AdversaryRecord | null> {
    const row = this.db.get<AdversaryRecordRow>(
      `SELECT * FROM adversary_records WHERE report_id = ?`,
      [reportId],
    );
    if (!row) return null;
    return {
      enabled: row.enabled === 1,
      roundLimit: row.round_limit,
      actualRounds: row.actual_rounds,
      converged: row.converged === 1,
      degraded: row.degraded === 1,
      disputes: JSON.parse(row.disputes) as Dispute[],
      verdicts: JSON.parse(row.verdicts) as Verdict[],
    };
  }

  /** 写入 annotation_results 表，返回 resultId。 */
  async saveAnnotationResult(result: AnnotationResult): Promise<string> {
    this.db.run(
      `INSERT INTO annotation_results
         (id, original_path, annotated_content, diff, annotation_count, status, confirmed_by, uninferrable_lines)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        result.resultId,
        result.originalPath,
        result.annotatedContent,
        result.diff,
        result.annotationCount,
        result.status,
        result.confirmedBy,
        JSON.stringify(result.uninferrableLines),
      ],
    );
    return result.resultId;
  }

  /** 按 id 查询注释结果，反序列化 uninferrable_lines JSON。 */
  async getAnnotationResult(resultId: string): Promise<AnnotationResult | null> {
    const row = this.db.get<AnnotationResultRow>(
      `SELECT * FROM annotation_results WHERE id = ?`,
      [resultId],
    );
    if (!row) return null;
    return {
      resultId: row.id,
      originalPath: row.original_path,
      annotatedContent: row.annotated_content,
      diff: row.diff,
      annotationCount: row.annotation_count,
      status: row.status as AnnotationStatus,
      confirmedBy: row.confirmed_by ?? '',
      uninferrableLines: JSON.parse(row.uninferrable_lines) as number[],
    };
  }

  /** 更新 annotation_results 状态字段。 */
  async updateAnnotationStatus(resultId: string, status: AnnotationStatus): Promise<void> {
    this.db.run(`UPDATE annotation_results SET status = ? WHERE id = ?`, [status, resultId]);
  }
}