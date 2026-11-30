/**
 * fullstack-adapt 组件 SQLite 迁移：新增 4 张表（adapt_plans / page_designs /
 * adapt_changes / adapt_merge_results）。
 *
 * 不修改既有表；DDL 使用 CREATE TABLE IF NOT EXISTS 保证幂等。
 * 遵循 plan-schema.ts 模式：DDL 字符串由 schema.ts 拼入 SCHEMA_SQL，
 * applyFullstackAdaptMigration 由 applyMigrations 调用做版本记账。
 */

import type { Db } from '../../repositories/db.js';

/** 4 张新表的 DDL（插入 SCHEMA_SQL 末尾）。 */
export const FULLSTACK_ADAPT_SCHEMA_DDL = `
-- ── 全栈工程适配与页面设计 ────────────────────────────────────────────
-- adapt_plans：适配方案主表。dimension_coverage 为 JSON 列（5 维覆盖），
-- status 承载适配合并生命周期（待确认/已合并/已回滚/已超时）。
-- 对抗记录（disputes/verdicts + 裁决元数据）同表持久化：adversary_record_id
-- 为记录逻辑 id，saveAdversaryRecord 在事务内回写（4 表约束，不新增第 5 表）。
CREATE TABLE IF NOT EXISTS adapt_plans (
  id                  TEXT PRIMARY KEY,
  scope               TEXT NOT NULL,
  granularity         TEXT NOT NULL,
  adapted_at          TEXT NOT NULL,
  dimension_coverage  TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT '待确认'
                      CHECK (status IN ('待确认', '已合并', '已回滚', '已超时')),
  adversary_record_id TEXT,
  adversary_enabled   INTEGER NOT NULL DEFAULT 0,
  adversary_round_limit   INTEGER NOT NULL DEFAULT 0,
  adversary_actual_rounds INTEGER NOT NULL DEFAULT 0,
  adversary_converged INTEGER NOT NULL DEFAULT 0,
  adversary_degraded  INTEGER NOT NULL DEFAULT 0,
  disputes            TEXT NOT NULL DEFAULT '[]',
  verdicts            TEXT NOT NULL DEFAULT '[]'
);

-- page_designs：页面设计稿表。component_structure / interface_mappings 为 JSON 列。
CREATE TABLE IF NOT EXISTS page_designs (
  id                   TEXT PRIMARY KEY,
  page_id              TEXT NOT NULL,
  page_type            TEXT NOT NULL,
  route_path           TEXT NOT NULL,
  component_structure  TEXT NOT NULL,
  interface_mappings   TEXT NOT NULL,
  design_status        TEXT NOT NULL DEFAULT '待确认'
                       CHECK (design_status IN ('待确认', '已确认', '已落地', '已冲突')),
  adversary_record_id  TEXT
);

-- adapt_changes：变更清单表。changes 为 JSON 列（AdaptChange[]）。
CREATE TABLE IF NOT EXISTS adapt_changes (
  id         TEXT PRIMARY KEY,
  changes    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- adapt_merge_results：合并结果表。changed_project / diff_view 为 JSON 列。
CREATE TABLE IF NOT EXISTS adapt_merge_results (
  id            TEXT PRIMARY KEY,
  plan_id       TEXT NOT NULL,
  project_path  TEXT NOT NULL,
  changed_project TEXT NOT NULL,
  diff_view     TEXT NOT NULL,
  change_count  INTEGER NOT NULL,
  merge_status  TEXT NOT NULL DEFAULT '待确认'
                CHECK (merge_status IN ('待确认', '已合并', '已回滚', '已超时')),
  merged_at     TEXT,
  rolled_back_at TEXT
);
`;

/** applyMigrations 的最小 DB 表面（与 schema.ts 的 MigrationDb 结构兼容）。 */
export interface FullstackAdaptMigrationDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T>(sql: string, params?: unknown): T | undefined;
}

/**
 * 应用 fullstack-adapt 迁移记账（version=11）。
 * 新表已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；
 * 此处显式做版本记账，旧库升上来后不会漏。
 * @returns 若本次新应用了 version=11 则返回 [11]，否则返回空数组。
 */
export function applyFullstackAdaptMigration(db: FullstackAdaptMigrationDb): number[] {
  const v11 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 11');
  if ((v11?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (11, '011-fullstack-adapt-surfaces', ?)`,
      [Date.now()],
    );
    return [11];
  }
  return [];
}