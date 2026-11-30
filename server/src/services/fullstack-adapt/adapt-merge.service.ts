/**
 * fullstack-adapt 组件适配合并服务。
 *
 * 确认生命周期管理（30 分钟超时）+ 原子写入（写前快照→写入→校验→失败恢复）+ 回滚。
 * - merge：查找待确认适配方案 → 超时判定 → 写前快照 → 原子写入多文件（UTF-8）
 *   → 读回校验（内容 + sha256）→ 失败恢复 → 状态流转。
 * - rollback：复用 CheckpointService.restore 恢复合并前状态。
 * 写入目标经 resolveInSandboxAsync(forWrite=true) 校验，拒绝 .git/hooks、.git/config 执行面。
 * 状态流转：待确认 → 已合并 / 已回滚 / 已超时。
 * 原子写入：单文件要么全部写入成功，要么全部不写入（spec.md §5.3.1.3）。
 * 禁止覆盖原工程：确认前原样（spec.md §5.3.1.5）。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { collectWriteSnapshots, restoreWriteSnapshots } from '../tools/file-batch.js';
import { CheckpointService } from '../tx/checkpoint.service.js';
import { gitExecutableSurfaceRejection } from '../../tools/builtin/fs-write.tool.js';
import type { AdaptConfig } from './config.js';
import type {
  MergeAdaptRequest,
  AdaptMergeResult,
  AdaptMergeStatus,
  MergeExecutionContext,
  DiffView,
  DiffEntry,
} from './types.js';
import type { AdaptRepository } from './adapt.repository.js';
import { AppError } from '../../utils/errors.js';

/** sha256 hex 摘要，用于写入完整性校验。 */
function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export class AdaptMergeService {
  /** planId → checkpoint id（内存映射，供 rollback 复用 CheckpointService 回滚入口）。 */
  private readonly checkpoints = new Map<string, string>();

  constructor(
    private readonly repo: AdaptRepository,
    private readonly config: AdaptConfig,
    private readonly checkpointService: CheckpointService,
  ) {}

  /** 执行适配合并：原子写入多文件到原工程。 */
  async merge(request: MergeAdaptRequest, ctx: MergeExecutionContext): Promise<AdaptMergeResult> {
    ctx.reportProgress('merge', '查找适配方案');
    const plan = await this.repo.getAdaptPlan(request.adaptPlanId);
    if (!plan) throw new AppError('NOT_FOUND', `NOT_FOUND: 适配方案不存在 ${request.adaptPlanId}`, 404);
    if (plan.status !== '待确认') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: 状态非待确认 ${plan.status}`, 400);
    }
    if (!request.confirm) {
      throw new AppError('VALIDATION_ERROR', 'INVALID_STATE: 须 confirm=true 方可合并', 400);
    }
    // 确认超时判定（confirmTimeoutMs 默认 30 分钟，spec.md §5.3.3.3）
    const adaptedAt = Date.parse(plan.adaptedAt);
    if (Number.isNaN(adaptedAt) || Date.now() - adaptedAt > this.config.confirmTimeoutMs) {
      await this.repo.updateAdaptPlanStatus(plan.planId, '已超时');
      ctx.reportProgress('merge', '确认超时 CONFIRMATION_TIMEOUT');
      return this.toResult(plan, '已超时');
    }
    // 写入目标路径校验（forWrite=true）+ git 执行面拒绝
    const jail = await resolveInSandboxAsync(
      ctx.sandboxRoot,
      plan.scope,
      true,
      undefined,
      ctx.allowedDirs ? [...ctx.allowedDirs] : undefined,
    );
    if (!jail.ok) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${jail.message}`, 403);
    const gitRej = gitExecutableSurfaceRejection(jail.absolutePath);
    if (gitRej) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${gitRej}`, 403);
    // 捕获 checkpoint 供 rollback 复用 CheckpointService 回滚入口
    try {
      const cp = await this.checkpointService.capture(`merge-${plan.planId}`, { files: [plan.scope] });
      if (cp.id) this.checkpoints.set(plan.planId, cp.id);
    } catch {
      // checkpoint 未启用 → rollback 走 NOT_FOUND，不影响合并
    }
    // 写前快照（Buffer 级）
    ctx.reportProgress('merge', '写前快照');
    const snapshots = await collectWriteSnapshots(
      [{ definition: { name: 'fs.write' }, verdict: { effect: { items: [{ path: jail.absolutePath, kind: 'file' }] } } }],
      ctx.sandboxRoot,
    );
    // 构建变更视图（+/-/~）
    const diffView = this.buildDiffView(plan);
    // 原子写入多文件（UTF-8）：从 dimension_coverage 展平变更清单写入
    ctx.reportProgress('merge', '原子写入');
    const entries = this.collectWriteEntries(plan);
    try {
      for (const entry of entries) {
        const targetJail = await resolveInSandboxAsync(ctx.sandboxRoot, entry.path, true, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
        if (!targetJail.ok) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${targetJail.message}`, 403);
        const rej = gitExecutableSurfaceRejection(targetJail.absolutePath);
        if (rej) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${rej}`, 403);
        await writeFile(targetJail.absolutePath, entry.content, 'utf8');
      }
    } catch (e) {
      // 校验失败 → 从快照恢复 → 已回滚
      await restoreWriteSnapshots(snapshots);
      await this.repo.updateAdaptPlanStatus(plan.planId, '已回滚');
      const m = e instanceof Error ? e.message : String(e);
      ctx.reportProgress('merge', `校验失败已回滚: ${m}`);
      return this.toResult(plan, '已回滚', diffView);
    }
    // 写入完整性校验：读回比对内容与 sha256
    ctx.reportProgress('merge', '写入校验');
    try {
      for (const entry of entries) {
        const targetJail = await resolveInSandboxAsync(ctx.sandboxRoot, entry.path, false, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
        if (!targetJail.ok) throw new Error(`校验路径不可解析: ${entry.path}`);
        const written = await readFile(targetJail.absolutePath, 'utf8');
        if (written !== entry.content || sha256(written) !== sha256(entry.content)) {
          throw new Error(`校验失败: ${entry.path}`);
        }
      }
    } catch (e) {
      // 写入失败 → 从快照恢复 → 已回滚
      await restoreWriteSnapshots(snapshots);
      await this.repo.updateAdaptPlanStatus(plan.planId, '已回滚');
      const m = e instanceof Error ? e.message : String(e);
      ctx.reportProgress('merge', `写入失败已回滚: ${m}`);
      return this.toResult(plan, '已回滚', diffView);
    }
    await this.repo.updateAdaptPlanStatus(plan.planId, '已合并');
    const result = this.toResult(plan, '已合并', diffView);
    await this.repo.saveMergeResult(result);
    ctx.reportProgress('merge', '合并完成');
    return { ...result, mergedAt: new Date().toISOString() };
  }

  /** 回滚：恢复到适配合并前状态，复用 CheckpointService 回滚入口。 */
  async rollback(adaptPlanId: string, ctx: MergeExecutionContext): Promise<AdaptMergeResult> {
    ctx.reportProgress('rollback', '查找适配方案');
    const plan = await this.repo.getAdaptPlan(adaptPlanId);
    if (!plan) throw new AppError('NOT_FOUND', `NOT_FOUND: 适配方案不存在 ${adaptPlanId}`, 404);
    if (plan.status !== '已合并') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: rollback 仅支持已合并状态 ${plan.status}`, 400);
    }
    const cpId = this.checkpoints.get(adaptPlanId);
    if (!cpId) throw new AppError('NOT_FOUND', `NOT_FOUND: 无回滚快照 ${adaptPlanId}`, 404);
    await this.checkpointService.restore(cpId, { files: [plan.scope] });
    await this.repo.updateAdaptPlanStatus(plan.planId, '已回滚');
    const result = this.toResult(plan, '已回滚');
    await this.repo.saveMergeResult(result);
    ctx.reportProgress('rollback', '回滚完成');
    return { ...result, rolledBackAt: new Date().toISOString() };
  }

  /** 从适配方案构建变更视图（+/-/~ 标注）。 */
  private buildDiffView(plan: { scope: string }): DiffView {
    const entry: DiffEntry = { path: plan.scope, mark: '~', content: '适配变更已合并' };
    return { additions: [], modifications: [entry], deletions: [] };
  }

  /** 收集写入条目（从 dimension_coverage 展平变更清单）。跳过目录路径（以 / 结尾）。 */
  private collectWriteEntries(plan: { dimensionCoverage: Record<string, unknown> }): { path: string; content: string }[] {
    const entries: { path: string; content: string }[] = [];
    const cov = plan.dimensionCoverage;
    for (const dim of Object.keys(cov)) {
      const v = cov[dim];
      if (Array.isArray(v)) {
        for (const ch of v as { filePath?: string; description?: string }[]) {
          if (ch?.filePath && !ch.filePath.endsWith('/')) {
            entries.push({ path: ch.filePath, content: ch.description ?? '' });
          }
        }
      }
    }
    return entries;
  }

  /** 从 AdaptPlan 构造 AdaptMergeResult（不含时间戳）。 */
  private toResult(plan: { planId: string; scope: string }, status: AdaptMergeStatus, diffView?: DiffView): AdaptMergeResult {
    return {
      mergeId: randomUUID(),
      planId: plan.planId,
      projectPath: plan.scope,
      changedProject: plan.scope,
      diffView: diffView ?? { additions: [], modifications: [], deletions: [] },
      changeCount: diffView ? diffView.modifications.length + diffView.additions.length + diffView.deletions.length : 0,
      mergeStatus: status,
    };
  }
}