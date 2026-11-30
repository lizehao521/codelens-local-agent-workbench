/**
 * post-sync-verify 组件 SQLite 迁移：新增 verify_records 表。
 *
 * 不修改既有表；DDL 使用 CREATE TABLE IF NOT EXISTS 保证幂等。
 * 遵循 fullstack-adapt/migration.ts 模式：DDL 字符串由 schema.ts 拼入 SCHEMA_SQL，
 * applyPostSyncVerifyMigration 由 applyMigrations 调用做版本记账。
 *
 * 版本冲突说明（design §1.1.2 指定 version=11，但 fullstack-adapt 已占用 version=11）：
 * 本任务使用 version=12（见 server/src/repositories/schema.ts 第 613-617 行 fullstack-adapt version=11）。
 */

import type { Db } from '../../repositories/db.js';

/** verify_records 表 DDL（插入 SCHEMA_SQL 末尾）。 */
export const POST_SYNC_VERIFY_SCHEMA_DDL = `
-- ── 仓库同步结果验证记录 ────────────────────────────────────────────────
-- verify_records：验证记录主表。completed_records / tracking_records 为 JSON 列。
CREATE TABLE IF NOT EXISTS verify_records (
  id                TEXT PRIMARY KEY,
  verified_at       TEXT NOT NULL,
  range             TEXT NOT NULL,
  completed_records TEXT NOT NULL,
  tracking_records  TEXT NOT NULL
);
`;

/** applyMigrations 的最小 DB 表面（与 schema.ts 的 MigrationDb 结构兼容）。 */
export interface PostSyncVerifyMigrationDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T>(sql: string, params?: unknown): T | undefined;
}

/**
 * 应用 post-sync-verify 迁移记账（version=12）。
 * 新表已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；
 * 此处显式做版本记账，旧库升上来后不会漏。
 * @returns 若本次新应用了 version=12 则返回 [12]，否则返回空数组。
 */
export function applyPostSyncVerifyMigration(db: PostSyncVerifyMigrationDb): number[] {
  const v12 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 12');
  if ((v12?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (12, '012-post-sync-verify-surfaces', ?)`,
      [Date.now()],
    );
    return [12];
  }
  return [];
}