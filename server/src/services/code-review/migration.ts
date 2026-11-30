/**
 * code-review 组件 SQLite 迁移：新增 3 张表（review_reports / annotation_results / adversary_records）。
 *
 * 不修改既有表；DDL 使用 CREATE TABLE IF NOT EXISTS 保证幂等。
 * 遵循 plan-schema.ts 模式：DDL 字符串由 schema.ts 拼入 SCHEMA_SQL，
 * applyCodeReviewMigration 由 applyMigrations 调用做版本记账。
 */

import type { Db } from '../../repositories/db.js';

/** 3 张新表的 DDL（插入 SCHEMA_SQL 末尾）。 */
export const CODE_REVIEW_SCHEMA_DDL = `
-- ── 代码质量审查与逻辑注释 ────────────────────────────────────────────
-- review_reports：审查报告主表。issues / dimension_coverage 为 JSON 列。
CREATE TABLE IF NOT EXISTS review_reports (
  id                  TEXT PRIMARY KEY,
  scope               TEXT NOT NULL,
  granularity         TEXT NOT NULL,
  reviewed_at         TEXT NOT NULL,
  issues              TEXT NOT NULL,
  dimension_coverage  TEXT NOT NULL,
  adversary_record_id TEXT
);

-- annotation_results：注释结果表。uninferrable_lines 为 JSON 列。
CREATE TABLE IF NOT EXISTS annotation_results (
  id                 TEXT PRIMARY KEY,
  original_path      TEXT NOT NULL,
  annotated_content  TEXT NOT NULL,
  diff               TEXT NOT NULL,
  annotation_count   INTEGER NOT NULL,
  status             TEXT NOT NULL,
  confirmed_by       TEXT,
  uninferrable_lines TEXT NOT NULL
);

-- adversary_records：对抗记录表。disputes / verdicts 为 JSON 列。
-- report_id 关联 review_reports.id（不设外键：审计记录不级联删除）。
CREATE TABLE IF NOT EXISTS adversary_records (
  id            TEXT PRIMARY KEY,
  report_id     TEXT NOT NULL,
  enabled       INTEGER NOT NULL,
  round_limit   INTEGER NOT NULL,
  actual_rounds INTEGER NOT NULL,
  converged     INTEGER NOT NULL,
  degraded      INTEGER NOT NULL,
  disputes      TEXT NOT NULL,
  verdicts      TEXT NOT NULL
);
`;

/** applyMigrations 的最小 DB 表面（与 schema.ts 的 MigrationDb 结构兼容）。 */
export interface CodeReviewMigrationDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T>(sql: string, params?: unknown): T | undefined;
}

/**
 * 应用 code-review 迁移记账（version=10）。
 * 新表已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；
 * 此处显式做版本记账，旧库升上来后不会漏。
 * @returns 若本次新应用了 version=10 则返回 [10]，否则返回空数组。
 */
export function applyCodeReviewMigration(db: CodeReviewMigrationDb): number[] {
  const v10 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 10');
  if ((v10?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (10, '010-code-review-surfaces', ?)`,
      [Date.now()],
    );
    return [10];
  }
  return [];
}