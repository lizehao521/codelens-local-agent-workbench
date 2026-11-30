/**
 * post-sync-verify 组件验证记录持久化仓库。
 *
 * 基于现有 SQLite 连接层（Db），操作 verify_records 表。
 * JSON 列（completed_records / tracking_records）在仓储层序列化/反序列化。
 *
 * 方法签名与 design.md §2.2.2.7 一致；底层 Db 为同步（node:sqlite），
 * 方法声明 async 以匹配接口契约。
 * 遵循 code-review/report.repository.ts 模式。
 */

import type { Db } from '../../repositories/db.js';
import type { VerifyRecord, TrackingItem, VerificationRecord } from './types.js';

// ── 行类型（DB 列 → 领域对象的中间表示）──

interface VerifyRecordRow {
  id: string;
  verified_at: string;
  range: string;
  completed_records: string;
  tracking_records: string;
}

export class VerifyRepository {
  constructor(private readonly db: Db) {}

  /** 写入 verify_records 表，返回 verifyId。 */
  async saveRecord(record: VerifyRecord): Promise<string> {
    this.db.run(
      `INSERT INTO verify_records
         (id, verified_at, range, completed_records, tracking_records)
       VALUES (?, ?, ?, ?, ?)`,
      [
        record.verifyId,
        record.verifiedAt,
        record.range,
        JSON.stringify(record.completedRecords),
        JSON.stringify(record.trackingRecords),
      ],
    );
    return record.verifyId;
  }

  /** 按 verifyId 查询，反序列化 completed_records / tracking_records JSON 列。 */
  async getRecord(verifyId: string): Promise<VerifyRecord | null> {
    const row = this.db.get<VerifyRecordRow>(`SELECT * FROM verify_records WHERE id = ?`, [verifyId]);
    if (!row) return null;
    return {
      verifyId: row.id,
      verifiedAt: row.verified_at,
      range: row.range as VerifyRecord['range'],
      completedRecords: JSON.parse(row.completed_records) as VerificationRecord[],
      trackingRecords: JSON.parse(row.tracking_records) as TrackingItem[],
    };
  }
}