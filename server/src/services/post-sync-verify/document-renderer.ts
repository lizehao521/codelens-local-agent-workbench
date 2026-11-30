/**
 * post-sync-verify 组件验证文本文档渲染器。
 *
 * 按 spec §4.4 可维护性约束组织文档结构：
 *   头部（验证时间戳 ISO 8601 精确到秒 + 验证范围）
 *   → 已完成验证区（每项独立成条：编号/结论/实证路径/备注）
 *   → 未完成追踪区（每项独立成条：追踪编号/状态/前置条件/阻塞原因/红线标识）
 *
 * 结论取值严格四值（验证通过/待验证/追踪中/异常）。
 * 范围过滤：范围=已完成时未完成追踪区为空；范围=未完成时已完成验证区为空。
 * 敏感信息脱敏：GOROOT 路径/SSH 地址不出现明文。
 * 纯函数无副作用。
 */

import type {
  VerifyRange,
  VerificationRecord,
  TrackingItem,
  VerificationConclusion,
} from './types.js';

/** GOROOT 路径脱敏模式。 */
const GOROOT_PATTERNS: readonly RegExp[] = [
  /GOROOT\s*=\s*\/[^\s`"']+/g,
  /\/usr\/local\/go[^\s`"']*/g,
  /\/opt\/go[0-9.]*[^\s`"']*/g,
];

/** SSH 地址脱敏模式。 */
const SSH_PATTERNS: readonly RegExp[] = [
  /git@[\w.-]+:[\w\/.-]+\.git/g,
  /ssh:\/\/[\w.@\/-]+/g,
];

/** 脱敏替换文本。 */
const GOROOT_MASK = '[GOROOT路径已脱敏]';
const SSH_MASK = '[SSH地址已脱敏]';

/** 对文本进行敏感信息脱敏。 */
function maskSensitive(text: string): string {
  let result = text;
  for (const re of GOROOT_PATTERNS) {
    result = result.replace(re, GOROOT_MASK);
  }
  for (const re of SSH_PATTERNS) {
    result = result.replace(re, SSH_MASK);
  }
  return result;
}

/** 渲染已完成验证区。 */
function renderCompletedArea(records: readonly VerificationRecord[]): string {
  if (records.length === 0) return '';
  const lines: string[] = ['## 已完成验证区', ''];
  for (const r of records) {
    lines.push(`### ${r.编号}`);
    lines.push(`- 结论：${r.结论}`);
    lines.push(`- 实证路径：${r.实证路径}`);
    lines.push(`- 备注：${r.备注 || '无'}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** 渲染未完成追踪区。 */
function renderTrackingArea(records: readonly TrackingItem[]): string {
  if (records.length === 0) return '';
  const lines: string[] = ['## 未完成追踪区', ''];
  for (const r of records) {
    lines.push(`### ${r.追踪编号}`);
    lines.push(`- 状态：${r.当前状态}`);
    lines.push(`- 前置条件：${r.落地前置条件}`);
    lines.push(`- 阻塞原因：${r.阻塞原因 || '无'}`);
    lines.push(`- 红线标识：${r.红线约束标识}`);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 验证文本文档渲染器。
 *
 * @param verifiedAt 验证时间戳（ISO 8601 精确到秒）
 * @param range 验证范围
 * @param completedRecords 已完成验证记录列表
 * @param trackingRecords 未完成追踪记录列表
 * @returns Markdown 文档全文
 */
export function renderDocument(
  verifiedAt: string,
  range: VerifyRange,
  completedRecords: readonly VerificationRecord[],
  trackingRecords: readonly TrackingItem[],
): string {
  // 范围过滤
  const showCompleted = range === '全部' || range === '已完成';
  const showTracking = range === '全部' || range === '未完成';

  const completedLines = showCompleted ? renderCompletedArea(completedRecords) : '';
  const trackingLines = showTracking ? renderTrackingArea(trackingRecords) : '';

  // 头部
  const header = `# 仓库同步结果验证文档\n\n验证时间：${verifiedAt}\n验证范围：${range}\n\n`;

  const doc = header + completedLines + trackingLines;
  // 敏感信息脱敏
  return maskSensitive(doc);
}

/** 验证结论四值类型导出（供外部校验文档结论取值）。 */
export type { VerificationConclusion };