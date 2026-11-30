/**
 * code-review 组件注释合并服务。
 *
 * 确认生命周期管理（30 分钟超时）+ 原子写入（写前快照→写入→校验→失败恢复）+ 回滚。
 * - merge：查找待确认结果 → 超时判定 → 写前快照 → 原子写入 → 校验 → 失败恢复 → 状态流转。
 * - rollback：复用 CheckpointService 回滚入口恢复合并前状态。
 * 写入目标经 resolveInSandboxAsync(forWrite=true) 校验，拒绝 .git/hooks、.git/config 执行面。
 * 状态流转：待确认 → 已合并 / 已回滚 / 已超时。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { collectWriteSnapshots, restoreWriteSnapshots } from '../tools/file-batch.js';
import { CheckpointService } from '../tx/checkpoint.service.js';
import { gitExecutableSurfaceRejection } from '../../tools/builtin/fs-write.tool.js';
import type { ReviewConfig } from './config.js';
import type { AnnotationResult, MergeResult, MergeExecutionContext, AnnotationStatus } from './types.js';
import type { ReportRepository } from './report.repository.js';
import { AppError } from '../../utils/errors.js';

/** sha256 hex 摘要，用于写入完整性校验。 */
function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export class MergeService {
  /** resultId → checkpoint id（内存映射，供 rollback 复用 CheckpointService 回滚入口）。 */
  private readonly checkpoints = new Map<string, string>();

  constructor(
    private readonly repo: ReportRepository,
    private readonly config: ReviewConfig,
    private readonly checkpointService: CheckpointService,
  ) {}

  /** 执行注释合并：原子写入注释后代码到原文件。 */
  async merge(resultId: string, ctx: MergeExecutionContext): Promise<MergeResult> {
    ctx.reportProgress('merge', '查找注释结果');
    const result = await this.repo.getAnnotationResult(resultId);
    if (!result) throw new AppError('NOT_FOUND', `NOT_FOUND: 注释结果不存在 ${resultId}`, 404);
    if (result.status !== '待确认') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: 状态非待确认 ${result.status}`, 400);
    }
    // 确认超时判定（30 分钟，config.confirmTimeoutMs）
    const createdAt = Date.parse(result.confirmedBy);
    if (Number.isNaN(createdAt) || Date.now() - createdAt > this.config.confirmTimeoutMs) {
      await this.repo.updateAnnotationStatus(resultId, '已超时');
      ctx.reportProgress('merge', '确认超时 CONFIRMATION_TIMEOUT');
      return this.toResult(result, '已超时');
    }
    // 写入目标路径校验（forWrite=true）+ git 执行面拒绝
    const jail = await resolveInSandboxAsync(
      ctx.sandboxRoot,
      result.originalPath,
      true,
      undefined,
      ctx.allowedDirs ? [...ctx.allowedDirs] : undefined,
    );
    if (!jail.ok) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${jail.message}`, 403);
    const gitRej = gitExecutableSurfaceRejection(jail.absolutePath);
    if (gitRej) throw new AppError('SECURITY_DENIED', `TOOL_SECURITY_DENIED: ${gitRej}`, 403);
    // 捕获 checkpoint 供 rollback 复用 CheckpointService 回滚入口
    // 必须在写入前捕获，否则 rollback 恢复的是注释后代码而非原始代码
    try {
      const cp = await this.checkpointService.capture(`merge-${resultId}`, { files: [result.originalPath] });
      if (cp.id) this.checkpoints.set(resultId, cp.id);
    } catch {
      // checkpoint 未启用 → rollback 走 NOT_FOUND，不影响合并
    }
    // 写前快照（Buffer 级）
    ctx.reportProgress('merge', '写前快照');
    const snapshots = await collectWriteSnapshots(
      [{ definition: { name: 'fs.write' }, verdict: { effect: { items: [{ path: jail.absolutePath, kind: 'file' }] } } }],
      ctx.sandboxRoot,
    );
    // 原子写入（UTF-8）
    ctx.reportProgress('merge', '原子写入');
    try {
      await writeFile(jail.absolutePath, result.annotatedContent, 'utf8');
    } catch (e) {
      // 写入失败 → 从快照恢复 → 已回滚
      await restoreWriteSnapshots(snapshots);
      await this.repo.updateAnnotationStatus(resultId, '已回滚');
      const m = e instanceof Error ? e.message : String(e);
      ctx.reportProgress('merge', `写入失败已回滚: ${m}`);
      return this.toResult(result, '已回滚');
    }
    // 写入完整性校验：读回比对内容与 sha256
    ctx.reportProgress('merge', '写入校验');
    const written = await readFile(jail.absolutePath, 'utf8');
    if (written !== result.annotatedContent || sha256(written) !== sha256(result.annotatedContent)) {
      await restoreWriteSnapshots(snapshots);
      await this.repo.updateAnnotationStatus(resultId, '已回滚');
      ctx.reportProgress('merge', '校验失败已回滚');
      return this.toResult(result, '已回滚');
    }
    await this.repo.updateAnnotationStatus(resultId, '已合并');
    ctx.reportProgress('merge', '合并完成');
    return { ...this.toResult(result, '已合并'), mergedAt: new Date().toISOString() };
  }

  /** 回滚：恢复到注释合并前状态，复用 CheckpointService 回滚入口。 */
  async rollback(resultId: string, ctx: MergeExecutionContext): Promise<MergeResult> {
    ctx.reportProgress('rollback', '查找注释结果');
    const result = await this.repo.getAnnotationResult(resultId);
    if (!result) throw new AppError('NOT_FOUND', `NOT_FOUND: 注释结果不存在 ${resultId}`, 404);
    if (result.status !== '已合并') {
      throw new AppError('VALIDATION_ERROR', `INVALID_STATE: rollback 仅支持已合并状态 ${result.status}`, 400);
    }
    const cpId = this.checkpoints.get(resultId);
    if (!cpId) throw new AppError('NOT_FOUND', `NOT_FOUND: 无回滚快照 ${resultId}`, 404);
    await this.checkpointService.restore(cpId, { files: [result.originalPath] });
    await this.repo.updateAnnotationStatus(resultId, '已回滚');
    ctx.reportProgress('rollback', '回滚完成');
    return { ...this.toResult(result, '已回滚'), rolledBackAt: new Date().toISOString() };
  }

  /** 从 AnnotationResult 构造 MergeResult（不含时间戳）。 */
  private toResult(result: AnnotationResult, status: AnnotationStatus): MergeResult {
    return {
      resultId: result.resultId,
      originalPath: result.originalPath,
      annotatedContent: result.annotatedContent,
      diff: result.diff,
      annotationCount: result.annotationCount,
      status,
    };
  }
}