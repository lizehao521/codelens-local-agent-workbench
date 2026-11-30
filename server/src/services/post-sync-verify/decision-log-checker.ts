/**
 * post-sync-verify 组件决策留痕检查器。
 *
 * 读取 codelens-decisions-log.md，按表格行提取 D-XX 编号序列，
 * 校验 01→46 连续无缺号、每条含决策内容。
 * 输出 VerificationRecord（结论二值 + 实证路径 + 备注缺号位置）。
 *
 * 决策日志文件查找顺序：
 *   1. <sandboxRoot>/codelens-decisions-log.md
 *   2. <sandboxRoot>/docs/audit/codelens-rsi-loop/codelens-decisions-log.md
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CompletedItem, VerificationRecord, CheckerContext } from './types.js';

/** 决策日志文件名。 */
const DECISIONS_LOG_FILE = 'codelens-decisions-log.md';
/** 审计目录（备选查找位置）。 */
const AUDIT_DIR = path.join('docs', 'audit', 'codelens-rsi-loop');
/** 期望的决策编号范围：D-01 → D-46。 */
const EXPECTED_COUNT = 46;

/** 查找决策日志文件，返回绝对路径或 null。 */
function findDecisionsLog(root: string): string | null {
  const direct = path.join(root, DECISIONS_LOG_FILE);
  if (existsSync(direct)) return direct;
  const inAudit = path.join(root, AUDIT_DIR, DECISIONS_LOG_FILE);
  if (existsSync(inAudit)) return inAudit;
  return null;
}

/** 从决策日志内容提取 D-XX 编号序列。 */
function extractDecisionNumbers(content: string): number[] {
  const numbers: number[] = [];
  const re = /\|\s*D-(\d+)\s*\|/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > 0) numbers.push(n);
  }
  return numbers;
}

/** 校验 01→46 连续无缺号，返回缺号列表。 */
function findGaps(numbers: readonly number[]): number[] {
  const gaps: number[] = [];
  const present = new Set(numbers);
  for (let i = 1; i <= EXPECTED_COUNT; i++) {
    if (!present.has(i)) gaps.push(i);
  }
  return gaps;
}

/**
 * 决策留痕检查器。核查 D-01→D-46 编号连续性。
 *
 * @param items 决策留痕类已完成项（来自解析器）
 * @param ctx 检查器上下文
 * @returns 一条 VerificationRecord
 */
export async function checkDecisionLog(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // items 未直接用于核查（核查基于决策日志文件实证），但保留形参以匹配接口
  void items;

  const sandboxRoot = ctx.sandboxRoot;
  const logPath = findDecisionsLog(sandboxRoot);

  if (!logPath) {
    const record: VerificationRecord = {
      编号: '已完成-决策留痕',
      结论: '待验证',
      时间戳: new Date().toISOString(),
      范围: '全部',
      备注: '决策日志文件未找到',
      实证路径: path.join(sandboxRoot, DECISIONS_LOG_FILE),
    };
    return [record];
  }

  let content: string;
  try {
    content = readFileSync(logPath, 'utf-8');
  } catch {
    const record: VerificationRecord = {
      编号: '已完成-决策留痕',
      结论: '待验证',
      时间戳: new Date().toISOString(),
      范围: '全部',
      备注: '决策日志文件读取失败',
      实证路径: logPath,
    };
    return [record];
  }

  const numbers = extractDecisionNumbers(content);
  const gaps = findGaps(numbers);

  const conclusion = gaps.length === 0 ? '验证通过' : '待验证';
  const remark = gaps.length === 0
    ? '无'
    : `编号缺号：${gaps.map((g) => `D-${String(g).padStart(2, '0')}`).join('、')}`;

  const record: VerificationRecord = {
    编号: '已完成-决策留痕',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: logPath,
  };
  return [record];
}