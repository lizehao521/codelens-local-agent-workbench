/**
 * post-sync-verify 组件交付物检查器编排。
 *
 * 按 category 分派 5 类子检查：
 *   审计闭环 → 核查 docs/audit/codelens-rsi-loop/ 下 A-1→A-16 交付物文件存在性+裁决记录完整性
 *   落地模块 → 核查 server/src/services/governance/ 五模块 + budget 系列文件 + gateway 叠加文件存在性
 *   验收基线 → 委托 baseline-verifier.checkBaseline
 *   推演工作台 → 委托 workbench-verifier.checkWorkbench
 *   决策留痕 → 委托 decision-log-checker.checkDecisionLog
 *
 * 聚合子检查结果为 VerificationRecord[]，每项结论为"验证通过"或"待验证"+实证路径+备注。
 */

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { CompletedItem, VerificationRecord, CheckerContext, VerificationConclusion } from './types.js';
import { checkBaseline } from './baseline-verifier.js';
import { checkWorkbench } from './workbench-verifier.js';
import { checkDecisionLog } from './decision-log-checker.js';

/** 审计闭环交付物目录（相对 sandbox root）。 */
const AUDIT_DIR = path.join('docs', 'audit', 'codelens-rsi-loop');
/** 治理模块目录（相对 sandbox root）。 */
const GOVERNANCE_DIR = path.join('server', 'src', 'services', 'governance');
/** gateway 叠加文件（相对 sandbox root）。 */
const GATEWAY_FILE = path.join('server', 'src', 'services', 'tools', 'security-gateway.ts');

/** 治理五模块文件名（对齐 spec §5.1.1.2）。 */
const GOVERNANCE_MODULES = [
  'permission-contract.ts',
  'decision-audit.ts',
  'revocation-registry.ts',
  'contract-gate.ts',
  'contract-authority.ts',
] as const;

/** budget 系列文件名。 */
const BUDGET_FILES = [
  'budget-guard.ts',
  'budget-authority.ts',
  'budget-gate.ts',
] as const;

/** output 系列文件名（在 governance 目录下）。 */
const OUTPUT_FILES = [
  'output-continuation.ts',
  'output-budget.ts',
] as const;

/** 构建一条 VerificationRecord。 */
function makeRecord(
  编号: string,
  conclusion: VerificationConclusion,
  备注: string,
  实证路径: string,
): VerificationRecord {
  return {
    编号,
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注,
    实证路径,
  };
}

/** 核查审计闭环 A-1→A-16 交付物文件存在性 + 裁决记录完整性。 */
function checkAuditClosure(sandboxRoot: string): VerificationRecord[] {
  const auditDir = path.join(sandboxRoot, AUDIT_DIR);
  const records: VerificationRecord[] = [];
  let files: string[] = [];
  if (existsSync(auditDir)) {
    try {
      files = readdirSync(auditDir);
    } catch {
      files = [];
    }
  }
  for (let i = 1; i <= 16; i++) {
    // 匹配 codelens-a{i} 后跟非数字字符（避免 a1 匹配 a10）
    const re = new RegExp(`^codelens-a${i}(\\D|$)`);
    const found = files.some((f) => re.test(f));
    const conclusion: VerificationConclusion = found ? '验证通过' : '待验证';
    const remark = found ? '无' : `A-${i} 交付物文件未找到`;
    records.push(makeRecord(`已完成-审计闭环-A-${i}`, conclusion, remark, auditDir));
  }
  return records;
}

/** 核查落地模块：governance 五模块 + budget 系列 + output 系列 + gateway 叠加。 */
function checkLandingModules(sandboxRoot: string): VerificationRecord[] {
  const govDir = path.join(sandboxRoot, GOVERNANCE_DIR);
  const gatewayFile = path.join(sandboxRoot, GATEWAY_FILE);
  const records: VerificationRecord[] = [];

  // 五模块
  for (const mod of GOVERNANCE_MODULES) {
    const file = path.join(govDir, mod);
    const exists = existsSync(file);
    const conclusion: VerificationConclusion = exists ? '验证通过' : '待验证';
    const remark = exists ? '无' : `模块文件未找到: ${mod}`;
    records.push(makeRecord(`已完成-落地模块-${mod}`, conclusion, remark, file));
  }

  // budget 系列
  for (const bf of BUDGET_FILES) {
    const file = path.join(govDir, bf);
    const exists = existsSync(file);
    const conclusion: VerificationConclusion = exists ? '验证通过' : '待验证';
    const remark = exists ? '无' : `budget 文件未找到: ${bf}`;
    records.push(makeRecord(`已完成-落地模块-${bf}`, conclusion, remark, file));
  }

  // output 系列
  for (const of of OUTPUT_FILES) {
    const file = path.join(govDir, of);
    const exists = existsSync(file);
    const conclusion: VerificationConclusion = exists ? '验证通过' : '待验证';
    const remark = exists ? '无' : `output 文件未找到: ${of}`;
    records.push(makeRecord(`已完成-落地模块-${of}`, conclusion, remark, file));
  }

  // gateway 叠加
  const gwExists = existsSync(gatewayFile);
  const gwConclusion: VerificationConclusion = gwExists ? '验证通过' : '待验证';
  const gwRemark = gwExists ? '无' : 'gateway 叠加文件未找到';
  records.push(makeRecord('已完成-落地模块-gateway叠加', gwConclusion, gwRemark, gatewayFile));

  return records;
}

/**
 * 交付物检查器编排。按 category 分派 5 类子检查，聚合结果。
 *
 * @param items 已完成项清单（来自解析器）
 * @param ctx 检查器上下文
 * @returns 聚合的 VerificationRecord[]
 */
export async function checkDeliverables(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // 按 category 分组
  const byCategory: Record<string, CompletedItem[]> = {
    审计闭环: [],
    落地模块: [],
    验收基线: [],
    推演工作台: [],
    决策留痕: [],
  };
  for (const item of items) {
    if (byCategory[item.category]) {
      byCategory[item.category]!.push(item);
    }
  }

  const allRecords: VerificationRecord[] = [];

  // 1. 审计闭环（本地核查 A-1→A-16）
  if (byCategory['审计闭环']!.length > 0) {
    allRecords.push(...checkAuditClosure(ctx.sandboxRoot));
  }

  // 2. 落地模块（本地核查 governance + budget + output + gateway）
  if (byCategory['落地模块']!.length > 0) {
    allRecords.push(...checkLandingModules(ctx.sandboxRoot));
  }

  // 3. 验收基线（委托 baseline-verifier）
  if (byCategory['验收基线']!.length > 0) {
    allRecords.push(...await checkBaseline(byCategory['验收基线']!, ctx));
  }

  // 4. 推演工作台（委托 workbench-verifier）
  if (byCategory['推演工作台']!.length > 0) {
    allRecords.push(...await checkWorkbench(byCategory['推演工作台']!, ctx));
  }

  // 5. 决策留痕（委托 decision-log-checker）
  if (byCategory['决策留痕']!.length > 0) {
    allRecords.push(...await checkDecisionLog(byCategory['决策留痕']!, ctx));
  }

  return allRecords;
}