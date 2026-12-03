/**
 * node:sqlite wrapper: connection lifecycle, pragmas, prepared-statement helpers,
 * and nested transactions via SAVEPOINT (DatabaseSync has no BEGIN nesting).
 */

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export interface Db {
  readonly raw: DatabaseSync;
  exec(sql: string): void;
  run(sql: string, params?: SqlParams): { changes: number; lastInsertRowid: number | bigint };
  get<T>(sql: string, params?: SqlParams): T | undefined;
  all<T>(sql: string, params?: SqlParams): T[];
  /** Runs `fn` inside a transaction; nested calls reuse the outer savepoint. */
  transaction<T>(fn: () => T): T;
  close(): void;
}

export type SqlParams = Array<string | number | null> | Record<string, string | number | null>;

const PRAGMAS = [
  // D33：新库启用增量 vacuum；已有库在首次维护 VACUUM 后同样转为 INCREMENTAL。
  'PRAGMA auto_vacuum = INCREMENTAL',
  'PRAGMA journal_mode = WAL',
  'PRAGMA foreign_keys = ON',
  'PRAGMA busy_timeout = 5000',
  'PRAGMA synchronous = NORMAL',
];

function openDatabase(filePath: string): DatabaseSync {
  if (filePath !== ':memory:') {
    const dir = path.dirname(filePath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  for (const pragma of PRAGMAS) db.exec(pragma);
  return db;
}

export function createDb(filePath: string): Db {
  const raw = openDatabase(filePath);
  let depth = 0;

  function normalize(params?: SqlParams): Array<string | number | null> | Record<string, string | number | null> | undefined {
    if (!params) return undefined;
    if (Array.isArray(params)) return params;
    return params;
  }

  return {
    raw,
    exec(sql: string): void {
      raw.exec(sql);
    },
    run(sql: string, params?: SqlParams) {
      const stmt = raw.prepare(sql);
      const norm = normalize(params);
      // 数组 → 位置参数展开；对象 → 命名参数整体绑定（node:sqlite 原生支持）。
      const result = norm === undefined
        ? stmt.run()
        : Array.isArray(norm)
          ? stmt.run(...norm)
          : stmt.run(norm);
      return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
    },
    get<T>(sql: string, params?: SqlParams): T | undefined {
      const stmt = raw.prepare(sql);
      const norm = normalize(params);
      const row = norm === undefined
        ? stmt.get()
        : Array.isArray(norm)
          ? stmt.get(...norm)
          : stmt.get(norm);
      return row as T | undefined;
    },
    all<T>(sql: string, params?: SqlParams): T[] {
      const stmt = raw.prepare(sql);
      const norm = normalize(params);
      const rows = norm === undefined
        ? stmt.all()
        : Array.isArray(norm)
          ? stmt.all(...norm)
          : stmt.all(norm);
      return rows as T[];
    },
    transaction<T>(fn: () => T): T {
      const savepoint = `sp_${depth}`;
      if (depth === 0) raw.exec('BEGIN');
      else raw.exec(`SAVEPOINT ${savepoint}`);
      depth += 1;
      try {
        const result = fn();
        if (depth === 1) raw.exec('COMMIT');
        else raw.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (err) {
        if (depth === 1) raw.exec('ROLLBACK');
        else raw.exec(`ROLLBACK TO ${savepoint}`);
        throw err;
      } finally {
        depth -= 1;
      }
    },
    close(): void {
      raw.close();
    },
  };
}
