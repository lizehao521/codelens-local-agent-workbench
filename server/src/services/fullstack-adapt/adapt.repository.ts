/**
 * fullstack-adapt 组件持久化仓库。
 *
 * 基于现有 SQLite 连接层（Db），操作 adapt_plans / page_designs / adapt_changes /
 * adapt_merge_results 4 张表。JSON 列（dimension_coverage / changes / disputes /
 * verdicts / interface_mappings / component_structure / diff_view / changed_project）
 * 在仓储层序列化/反序列化。
 *
 * 方法签名与 design.md §2.2.2.8 一致；底层 Db 为同步（node:sqlite），
 * 方法声明 async 以匹配接口契约。
 * 复用 ReportRepository 的 JSON 列序列化/反序列化 + 事务模式。
 */

import { randomUUID } from 'node:crypto';
import type { Db } from '../../repositories/db.js';
import type {
  AdaptPlan,
  AdaptChange,
  PageDesign,
  AdaptMergeResult,
  AdversaryRecord,
  AdaptMergeStatus,
  PageDesignStatus,
} from './types.js';

// ── 行类型（DB 列 → 领域对象的中间表示）──

interface AdaptPlanRow {
  id: string;
  scope: string;
  granularity: string;
  adapted_at: string;
  dimension_coverage: string;
  status: string;
  adversary_record_id: string | null;
  adversary_enabled: number;
  adversary_round_limit: number;
  adversary_actual_rounds: number;
  adversary_converged: number;
  adversary_degraded: number;
  disputes: string;
  verdicts: string;
}

interface PageDesignRow {
  id: string;
  page_id: string;
  page_type: string;
  route_path: string;
  component_structure: string;
  interface_mappings: string;
  design_status: string;
  adversary_record_id: string | null;
}

interface AdaptChangeRow {
  id: string;
  changes: string;
  created_at: number;
}

interface AdaptMergeResultRow {
  id: string;
  plan_id: string;
  project_path: string;
  changed_project: string;
  diff_view: string;
  change_count: number;
  merge_status: string;
  merged_at: string | null;
  rolled_back_at: string | null;
}

interface AdversaryRecordRow {
  id: string;
  plan_id: string;
  enabled: number;
  round_limit: number;
  actual_rounds: number;
  converged: number;
  degraded: number;
  disputes: string;
  verdicts: string;
}

export class AdaptRepository {
  constructor(private readonly db: Db) {}

  /** 写入 adapt_plans 表，返回 planId。 */
  async saveAdaptPlan(plan: AdaptPlan): Promise<string> {
    this.db.run(
      `INSERT INTO adapt_plans
         (id, scope, granularity, adapted_at, dimension_coverage, status, adversary_record_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        plan.planId,
        plan.scope,
        plan.granularity,
        plan.adaptedAt,
        JSON.stringify(plan.dimensionCoverage),
        plan.status ?? '待确认',
        plan.adversaryRecordId ?? null,
      ],
    );
    return plan.planId;
  }

  /** 按 id 查询适配方案，反序列化 dimension_coverage JSON。 */
  async getAdaptPlan(planId: string): Promise<AdaptPlan | null> {
    const row = this.db.get<AdaptPlanRow>(`SELECT * FROM adapt_plans WHERE id = ?`, [planId]);
    if (!row) return null;
    return {
      planId: row.id,
      scope: row.scope,
      granularity: row.granularity as AdaptPlan['granularity'],
      adaptedAt: row.adapted_at,
      dimensionCoverage: JSON.parse(row.dimension_coverage),
      status: row.status as AdaptPlan['status'],
      adversaryRecordId: row.adversary_record_id ?? undefined,
    };
  }

  /** 更新适配方案状态（适配合并生命周期流转）。 */
  async updateAdaptPlanStatus(planId: string, status: NonNullable<AdaptPlan['status']>): Promise<void> {
    this.db.run(`UPDATE adapt_plans SET status = ? WHERE id = ?`, [status, planId]);
  }

  /** 写入 page_designs 表，返回 designId。 */
  async savePageDesign(design: PageDesign): Promise<string> {
    this.db.run(
      `INSERT INTO page_designs
         (id, page_id, page_type, route_path, component_structure, interface_mappings, design_status, adversary_record_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        design.designId,
        design.pageId,
        design.pageType,
        design.routePath,
        JSON.stringify(design.componentStructure),
        JSON.stringify(design.interfaceMappings),
        design.designStatus,
        design.adversaryRecordId ?? null,
      ],
    );
    return design.designId;
  }

  /** 按 id 查询页面设计稿，反序列化 component_structure / interface_mappings JSON。 */
  async getPageDesign(designId: string): Promise<PageDesign | null> {
    const row = this.db.get<PageDesignRow>(`SELECT * FROM page_designs WHERE id = ?`, [designId]);
    if (!row) return null;
    return {
      designId: row.id,
      pageId: row.page_id,
      pageType: row.page_type as PageDesign['pageType'],
      routePath: row.route_path,
      componentStructure: JSON.parse(row.component_structure),
      interfaceMappings: JSON.parse(row.interface_mappings),
      designStatus: row.design_status as PageDesignStatus,
      adversaryRecordId: row.adversary_record_id ?? undefined,
    };
  }

  /** 写入 adapt_changes 表（变更清单 JSON 列）。 */
  async saveAdaptChanges(changes: AdaptChange[]): Promise<void> {
    this.db.run(
      `INSERT INTO adapt_changes (id, changes, created_at) VALUES (?, ?, ?)`,
      [randomUUID(), JSON.stringify(changes), Date.now()],
    );
  }

  /** 写入 adapt_merge_results 表，返回 mergeId。 */
  async saveMergeResult(result: AdaptMergeResult): Promise<string> {
    this.db.run(
      `INSERT INTO adapt_merge_results
         (id, plan_id, project_path, changed_project, diff_view, change_count, merge_status, merged_at, rolled_back_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        result.mergeId,
        result.planId,
        result.projectPath,
        result.changedProject,
        JSON.stringify(result.diffView),
        result.changeCount,
        result.mergeStatus,
        result.mergedAt ?? null,
        result.rolledBackAt ?? null,
      ],
    );
    return result.mergeId;
  }

  /** 按 plan_id 查询合并结果（取最新一条）。 */
  async getMergeResultByPlan(planId: string): Promise<AdaptMergeResult | null> {
    const row = this.db.get<AdaptMergeResultRow>(
      `SELECT * FROM adapt_merge_results WHERE plan_id = ? ORDER BY rowid DESC LIMIT 1`,
      [planId],
    );
    if (!row) return null;
    return this.toMergeResult(row);
  }

  /**
   * 写入对抗记录到 adapt_plans（disputes/verdicts/元数据 JSON 列），
   * 并回写 adversary_record_id（原子事务，SAVEPOINT 嵌套）。
   * 4 表约束下对抗记录与适配方案同表持久化。
   */
  async saveAdversaryRecord(record: AdversaryRecord, planId: string): Promise<void> {
    const recordId = randomUUID();
    this.db.transaction(() => {
      this.db.run(
        `UPDATE adapt_plans SET
           adversary_record_id = ?,
           adversary_enabled = ?,
           adversary_round_limit = ?,
           adversary_actual_rounds = ?,
           adversary_converged = ?,
           adversary_degraded = ?,
           disputes = ?,
           verdicts = ?
         WHERE id = ?`,
        [
          recordId,
          record.enabled ? 1 : 0,
          record.roundLimit,
          record.actualRounds,
          record.converged ? 1 : 0,
          record.degraded ? 1 : 0,
          JSON.stringify(record.disputes),
          JSON.stringify(record.verdicts),
          planId,
        ],
      );
    });
  }

  /** 按 plan_id 查询对抗记录，反序列化 disputes / verdicts JSON。 */
  async getAdversaryRecord(planId: string): Promise<AdversaryRecord | null> {
    const row = this.db.get<AdaptPlanRow>(`SELECT * FROM adapt_plans WHERE id = ?`, [planId]);
    if (!row) return null;
    if (!row.adversary_record_id) return null;
    return {
      enabled: row.adversary_enabled === 1,
      roundLimit: row.adversary_round_limit,
      actualRounds: row.adversary_actual_rounds,
      converged: row.adversary_converged === 1,
      degraded: row.adversary_degraded === 1,
      disputes: JSON.parse(row.disputes),
      verdicts: JSON.parse(row.verdicts),
    };
  }

  /** 行 → 领域对象（合并结果）。 */
  private toMergeResult(row: AdaptMergeResultRow): AdaptMergeResult {
    return {
      mergeId: row.id,
      planId: row.plan_id,
      projectPath: row.project_path,
      changedProject: row.changed_project,
      diffView: JSON.parse(row.diff_view),
      changeCount: row.change_count,
      mergeStatus: row.merge_status as AdaptMergeStatus,
      mergedAt: row.merged_at ?? undefined,
      rolledBackAt: row.rolled_back_at ?? undefined,
    };
  }
}