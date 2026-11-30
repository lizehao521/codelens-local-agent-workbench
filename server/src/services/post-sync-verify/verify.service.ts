/**
 * post-sync-verify 组件验证编排服务。
 *
 * 编排流程：入参校验 → resolveInSandboxAsync 路径校验 → parseReport 解析报告
 * → 按 range 过滤（全部/已完成/未完成）→ checkDeliverables 已完成核查
 * + trackUncompleted 未完成追踪 → renderDocument 渲染文档
 * → reportRepository.saveRecord 持久化 → 返回 VerifyResult。
 *
 * 异常映射：
 *   报告不存在 → AppError('NOT_FOUND', 'REPORT_NOT_FOUND: ...')
 *   解析失败 → AppError('REPORT_PARSE_FAILED', 'REPORT_PARSE_FAILED: ...')
 *   超时 → AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: ...')
 *
 * 单次流程 ≤60s。
 */

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { AppError, isAppError } from '../../utils/errors.js';
import type {
  VerifyRequest,
  VerifyResult,
  VerifyExecutionContext,
  VerifyRecord,
  CheckerContext,
  VerificationRecord,
  TrackingItem,
} from './types.js';
import type { VerifyConfig } from './config.js';
import type { VerifyRepository } from './report.repository.js';
import { parseReport } from './report-parser.js';
import { checkDeliverables } from './deliverable-checker.js';
import { trackUncompleted } from './tracker.js';
import { renderDocument } from './document-renderer.js';

export class VerifyService {
  constructor(
    private readonly repository: VerifyRepository,
    private readonly config: VerifyConfig,
  ) {}

  /**
   * 验证入口。编排解析 → 核查 → 追踪 → 渲染 → 持久化。
   *
   * @param request 验证请求
   * @param ctx 验证执行上下文
   * @returns 验证结果（含 document 全文 + verifyId + records）
   */
  async verify(request: VerifyRequest, ctx: VerifyExecutionContext): Promise<VerifyResult> {
    ctx.reportProgress('verify', '开始验证');

    // 1. 入参校验
    if (!request.reportPath || request.reportPath.trim() === '') {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: reportPath 必填', 400);
    }
    if (!['全部', '已完成', '未完成'].includes(request.range)) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: range 须为 全部/已完成/未完成', 400);
    }

    // 2. 超时前置检查
    if (ctx.signal.aborted) {
      throw new AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: 验证超时（信号已中止）');
    }

    // 3. 路径校验（只读 forWrite=false）
    const jail = await resolveInSandboxAsync(
      ctx.sandboxRoot,
      request.reportPath,
      false,
      undefined,
      ctx.allowedDirs ? [...ctx.allowedDirs] : undefined,
    );
    if (!jail.ok) {
      throw new AppError('NOT_FOUND', `REPORT_NOT_FOUND: 报告路径校验失败: ${jail.message}`);
    }
    const reportAbsPath = jail.absolutePath;

    // 4. 读取报告
    let content: string;
    try {
      content = readFileSync(reportAbsPath, 'utf-8');
    } catch {
      throw new AppError('NOT_FOUND', `REPORT_NOT_FOUND: 报告文件不存在: ${request.reportPath}`);
    }

    // 5. 解析报告
    ctx.reportProgress('verify', '解析报告');
    let report;
    try {
      report = parseReport(content, request.reportPath);
    } catch (err) {
      if (isAppError(err)) throw err;
      throw new AppError(
        'REPORT_PARSE_FAILED',
        `REPORT_PARSE_FAILED: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // 6. 超时检查
    if (ctx.signal.aborted) {
      throw new AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: 验证超时（解析后信号已中止）');
    }

    // 7. 按 range 过滤 + 核查/追踪
    const range = request.range;
    let completedRecords: VerificationRecord[] = [];
    let trackingRecords: TrackingItem[] = [];

    const checkerCtx: CheckerContext = {
      sandboxRoot: ctx.sandboxRoot,
      allowedDirs: ctx.allowedDirs,
      signal: ctx.signal,
    };

    if (range === '全部' || range === '已完成') {
      ctx.reportProgress('verify', '核查已完成项');
      completedRecords = [...await checkDeliverables(report.completedItems, checkerCtx)];
    }

    if (ctx.signal.aborted) {
      throw new AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: 验证超时（核查后信号已中止）');
    }

    if (range === '全部' || range === '未完成') {
      ctx.reportProgress('verify', '追踪未完成项');
      trackingRecords = [...trackUncompleted(report.uncompletedItems)];
    }

    // 8. 渲染文档
    ctx.reportProgress('verify', '渲染文档');
    const verifiedAt = new Date().toISOString();
    const document = renderDocument(verifiedAt, range, completedRecords, trackingRecords);

    // 9. 持久化
    const verifyRecord: VerifyRecord = {
      verifyId: randomUUID(),
      verifiedAt,
      range,
      completedRecords,
      trackingRecords,
    };
    await this.repository.saveRecord(verifyRecord);

    // 10. 超时检查
    if (ctx.signal.aborted) {
      throw new AppError('TOOL_TIMEOUT', 'VERIFY_TIMEOUT: 验证超时（持久化后信号已中止）');
    }

    ctx.reportProgress('verify', `验证完成：${range}`);

    return {
      verifyId: verifyRecord.verifyId,
      verifiedAt,
      range,
      completedRecords,
      trackingRecords,
      document,
    };
  }
}