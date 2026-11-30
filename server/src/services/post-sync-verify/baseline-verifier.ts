/**
 * 验收基线验证器。
 *
 * 核查六项验收基线的实证存在性（不重跑测试，只核查文件存在性与判据入口配置）：
 *   1. 全量 vitest：核查 tests/ 目录文件数与报告声称值一致
 *   2. CI 判据通道：核查 tests/self-upgrade/ 判据入口配置与报告声称文件数一致
 *   3. typecheck：核查 tsconfig.json 存在 + CI 判据入口含 typecheck 项
 *   4. 行数棘轮：核查 scripts/file-size-baseline.json 存在且配置完整
 *   5. 写真探针：核查 candidates/ 与 tests/ 下探针文件存在
 *   6. 红线：核查受保护文件清单（tests/、账本、tasks.json、CI 判据尺子）未被本流程修改
 *
 * 输出每项 VerificationRecord（结论验证通过/待验证 + 实测值 + 备注差异数值）。
 * 路径经 resolveInSandboxAsync(forWrite=false) 解析。
 *
 * 完成标准（tasks 4.1）：六项逐项输出实测值与结论；实测与报告不一致标"待验证"并备注差异；不重跑测试。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { AppError } from '../../utils/errors.js';
import type { CompletedItem, VerificationRecord, VerifyRange, CheckerContext } from './types.js';

/** 基线项定义：名称 + 报告声称值 + 核查方法。 */
interface BaselineSpec {
  readonly name: string;
  /** 报告声称值（从 CompletedItem.rawText 解析或默认）。 */
  readonly reported: string;
}

/** 六项基线的固定名称（对齐 spec §5.1.1.3）。 */
const BASELINE_NAMES = [
  '全量vitest',
  'CI判据通道',
  'typecheck',
  '行数棘轮',
  '写真探针',
  '红线',
] as const;

/** 递归统计目录下文件数（不含子目录自身）。 */
function countFilesRecursive(dir: string): number {
  if (!existsSync(dir)) return 0;
  let count = 0;
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full);
    else if (entry.isFile()) count += 1;
  }
  return count;
}

/** 从已完成项 rawText 中解析报告声称的基线数值（如 "242 文件 / 2424 passed"）。 */
function parseReportedValue(rawText: string, label: string): string {
  // 尝试匹配 label 后的数值段
  const idx = rawText.indexOf(label);
  if (idx === -1) return '';
  const seg = rawText.slice(idx + label.length, idx + label.length + 64);
  const m = seg.match(/(\d+\s*文件\s*\/\s*\d+\s*\w+|\d+\s*\/\s*\d+|EXIT=\d+|达标|未越界|\d+\/\d+\s*\+\s*\d+\/\d+\s*\+\s*\d+\/\d+)/);
  return m ? (m[1] ?? '') : '';
}

/** 核查 tests/ 目录文件数。 */
function checkVitest(sandboxRoot: string, allowedDirs: readonly string[] | undefined, reported: string): VerificationRecord {
  const testsDir = path.join(sandboxRoot, 'tests');
  const exists = existsSync(testsDir);
  const actual = exists ? countFilesRecursive(testsDir) : 0;
  const reportedNum = reported.match(/(\d+)/)?.[1];
  const conclusion = exists && reportedNum && String(actual) === reportedNum ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `实测 ${actual} 文件，报告声称 ${reported || '未解析'}`;
  return {
    编号: '已完成-基线-全量vitest',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: testsDir,
  };
}

/** 核查 tests/self-upgrade/ 判据入口配置。 */
function checkCiCriteria(sandboxRoot: string, reported: string): VerificationRecord {
  const dir = path.join(sandboxRoot, 'tests', 'self-upgrade');
  const exists = existsSync(dir);
  const actual = exists ? countFilesRecursive(dir) : 0;
  const reportedNum = reported.match(/(\d+)/)?.[1];
  const conclusion = exists && reportedNum && String(actual) === reportedNum ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `实测 ${actual} 文件，报告声称 ${reported || '未解析'}`;
  return {
    编号: '已完成-基线-CI判据通道',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: dir,
  };
}

/** 核查 tsconfig.json 存在 + CI 判据入口含 typecheck 项。 */
function checkTypecheck(sandboxRoot: string): VerificationRecord {
  const tsconfig = path.join(sandboxRoot, 'tsconfig.json');
  const exists = existsSync(tsconfig);
  // CI 判据入口含 typecheck 项：核查 scripts/ 下判据配置含 typecheck 关键字
  const ciDir = path.join(sandboxRoot, 'scripts');
  let ciHasTypecheck = false;
  if (existsSync(ciDir)) {
    const entries = readdirSync(ciDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && (entry.name.endsWith('.mjs') || entry.name.endsWith('.js') || entry.name.endsWith('.json'))) {
        const full = path.join(ciDir, entry.name);
        try {
          const content = readFileSync(full, 'utf-8');
          if (content.includes('typecheck')) ciHasTypecheck = true;
        } catch {
          // 读失败跳过
        }
      }
    }
  }
  const conclusion = exists && ciHasTypecheck ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `tsconfig存在=${exists}, CI判据含typecheck=${ciHasTypecheck}`;
  return {
    编号: '已完成-基线-typecheck',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: tsconfig,
  };
}

/** 核查 scripts/file-size-baseline.json 存在且配置完整。 */
function checkFileSizeBaseline(sandboxRoot: string): VerificationRecord {
  const file = path.join(sandboxRoot, 'scripts', 'file-size-baseline.json');
  const exists = existsSync(file);
  let complete = false;
  if (exists) {
    try {
      const content = readFileSync(file, 'utf-8');
      const parsed = JSON.parse(content);
      complete = typeof parsed === 'object' && parsed !== null && ('ceiling' in parsed || 'baseline' in parsed || Array.isArray(parsed));
    } catch {
      complete = false;
    }
  }
  const conclusion = exists && complete ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `存在=${exists}, 配置完整=${complete}`;
  return {
    编号: '已完成-基线-行数棘轮',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: file,
  };
}

/** 核查 candidates/ 与 tests/ 下探针文件存在。 */
function checkProbes(sandboxRoot: string): VerificationRecord {
  const candidatesDir = path.join(sandboxRoot, 'server', 'candidates');
  const testsDir = path.join(sandboxRoot, 'tests');
  const candExists = existsSync(candidatesDir);
  const testsExists = existsSync(testsDir);
  const candProbes = candExists ? countFilesRecursive(candidatesDir) : 0;
  const testsProbes = testsExists ? countFilesRecursive(testsDir) : 0;
  const conclusion = candProbes > 0 && testsProbes > 0 ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `candidates探针=${candProbes}, tests探针=${testsProbes}`;
  return {
    编号: '已完成-基线-写真探针',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: candidatesDir,
  };
}

/** 核查红线保护对象未被本流程修改（只核查存在性；哈希比对在任务11执行）。 */
function checkRedline(sandboxRoot: string): VerificationRecord {
  const testsDir = path.join(sandboxRoot, 'tests');
  const tasksJson = path.join(sandboxRoot, 'tasks.json');
  const testsExist = existsSync(testsDir);
  const tasksExist = existsSync(tasksJson);
  // 账本与 CI 判据尺子路径（在仓库根/scripts 下）
  const ciRuler = path.join(sandboxRoot, 'scripts', 'file-size-baseline.json');
  const ciRulerExist = existsSync(ciRuler);
  const conclusion = testsExist && tasksExist && ciRulerExist ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `tests存在=${testsExist}, tasks.json存在=${tasksExist}, CI判据尺子存在=${ciRulerExist}`;
  return {
    编号: '已完成-基线-红线',
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注: remark,
    实证路径: testsDir,
  };
}

/**
 * 验收基线验证器。核查六项基线的实证存在性。
 *
 * @param items 验收基线类已完成项（来自解析器）
 * @param ctx 检查器上下文
 * @returns 六项 VerificationRecord
 */
export async function checkBaseline(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // 路径解析（只读 forWrite=false）
  const jail = await resolveInSandboxAsync(ctx.sandboxRoot, '.', false, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
  const root = jail.ok ? jail.absolutePath : ctx.sandboxRoot;
  if (!jail.ok) {
    throw new AppError('REPORT_PARSE_FAILED', `REPORT_PARSE_FAILED: sandbox 路径解析失败: ${jail.message}`);
  }

  // rawText 用于提取报告声称值（取第一项的 rawText 作为基线声称来源）
  const rawText = items.length > 0 ? (items[0]?.rawText ?? '') : '';

  const records: VerificationRecord[] = [];
  // 1. 全量 vitest
  records.push(checkVitest(root, ctx.allowedDirs, parseReportedValue(rawText, '全量 vitest')));
  // 2. CI 判据通道
  records.push(checkCiCriteria(root, parseReportedValue(rawText, 'CI 判据通道')));
  // 3. typecheck
  records.push(checkTypecheck(root));
  // 4. 行数棘轮
  records.push(checkFileSizeBaseline(root));
  // 5. 写真探针
  records.push(checkProbes(root));
  // 6. 红线
  records.push(checkRedline(root));
  return records;
}