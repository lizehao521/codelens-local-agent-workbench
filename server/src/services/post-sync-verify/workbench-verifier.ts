/**
 * post-sync-verify 组件推演工作台验证器。
 *
 * 核查五项工程要素的存在性（不重跑测试，只核查文件/目录/配置存在性）：
 *   1. React 19+Vite 6+TS 前端：codelens-evolution-workbench/client/ 目录 + package.json 依赖版本
 *   2. Express 4+node:sqlite 后端：codelens-evolution-workbench/server/ 目录 + 依赖
 *   3. 六视图+OpsConsole：前端视图组件文件存在
 *   4. 10 个 /api/ops/* 端点：后端路由文件 + 端点定义
 *   5. 26 份裁决产物数据源：docs/audit/codelens-rsi-loop/ 下数据源文件数
 *
 * 每项输出 VerificationRecord（结论二值 + 实证路径）。
 * 路径经 resolveInSandboxAsync(forWrite=false) 解析。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import { AppError } from '../../utils/errors.js';
import type { CompletedItem, VerificationRecord, CheckerContext } from './types.js';

/** 推演工作台根目录（相对 sandbox root）。 */
const WORKBENCH_DIR = 'codelens-evolution-workbench';
/** 前端目录。 */
const CLIENT_DIR = path.join(WORKBENCH_DIR, 'client');
/** 后端目录。 */
const SERVER_DIR = path.join(WORKBENCH_DIR, 'server');
/** 前端源码目录。 */
const CLIENT_SRC_DIR = path.join(CLIENT_DIR, 'src');
/** 后端源码目录。 */
const SERVER_SRC_DIR = path.join(SERVER_DIR, 'src');
/** 裁决产物数据源目录。 */
const AUDIT_DIR = path.join('docs', 'audit', 'codelens-rsi-loop');

/** 六视图 + OpsConsole 视图组件文件。 */
const VIEW_COMPONENTS = [
  'Dashboard.tsx',
  'Timeline.tsx',
  'DuelBoard.tsx',
  'ProbePipeline.tsx',
  'OpsConsole.tsx',
  'DecisionsView.tsx',
  'RoundDetail.tsx',
] as const;

/** 后端路由文件。 */
const OPS_ROUTER_FILE = path.join(SERVER_SRC_DIR, 'ops-router.ts');

/** 构建一条 VerificationRecord。 */
function makeRecord(
  编号: string,
  conclusion: '验证通过' | '待验证',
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

/** 核查前端：React 19+Vite 6+TS。 */
function checkFrontend(root: string): VerificationRecord {
  const clientDir = path.join(root, CLIENT_DIR);
  const pkgFile = path.join(clientDir, 'package.json');
  const srcDir = path.join(root, CLIENT_SRC_DIR);
  const dirExists = existsSync(clientDir);
  let pkgOk = false;
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf-8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const react = deps['react'] ?? '';
      const vite = deps['vite'] ?? '';
      pkgOk = react.startsWith('19') && vite.startsWith('6');
    } catch {
      pkgOk = false;
    }
  }
  const srcExists = existsSync(srcDir);
  const conclusion = dirExists && pkgOk && srcExists ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `目录存在=${dirExists}, 依赖版本OK=${pkgOk}, src存在=${srcExists}`;
  return makeRecord('已完成-工作台-前端', conclusion, remark, clientDir);
}

/** 核查后端：Express 4+node:sqlite。 */
function checkBackend(root: string): VerificationRecord {
  const serverDir = path.join(root, SERVER_DIR);
  const pkgFile = path.join(serverDir, 'package.json');
  const srcDir = path.join(root, SERVER_SRC_DIR);
  const dirExists = existsSync(serverDir);
  let pkgOk = false;
  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf-8')) as { dependencies?: Record<string, string> };
      const express = pkg.dependencies?.['express'] ?? '';
      pkgOk = express.startsWith('4');
    } catch {
      pkgOk = false;
    }
  }
  // node:sqlite 核查：后端源码含 node:sqlite 引用
  let usesNodeSqlite = false;
  if (existsSync(srcDir)) {
    try {
      const entries = readdirSync(srcDir);
      for (const entry of entries) {
        if (entry.endsWith('.ts')) {
          const content = readFileSync(path.join(srcDir, entry), 'utf-8');
          if (content.includes('node:sqlite')) {
            usesNodeSqlite = true;
            break;
          }
        }
      }
    } catch {
      // 读失败跳过
    }
  }
  const conclusion = dirExists && pkgOk && usesNodeSqlite ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `目录存在=${dirExists}, express4=${pkgOk}, node:sqlite=${usesNodeSqlite}`;
  return makeRecord('已完成-工作台-后端', conclusion, remark, serverDir);
}

/** 核查六视图+OpsConsole 视图组件。 */
function checkViews(root: string): VerificationRecord {
  const srcDir = path.join(root, CLIENT_SRC_DIR);
  const componentsDir = path.join(srcDir, 'components');
  const dirsToCheck = [srcDir, componentsDir];
  let found = 0;
  let total = VIEW_COMPONENTS.length;
  for (const dir of dirsToCheck) {
    if (!existsSync(dir)) continue;
    try {
      const files = readdirSync(dir);
      for (const vc of VIEW_COMPONENTS) {
        if (files.includes(vc)) found++;
      }
    } catch {
      // 读失败跳过
    }
  }
  const conclusion = found === total ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `视图组件 ${found}/${total}`;
  return makeRecord('已完成-工作台-视图', conclusion, remark, srcDir);
}

/** 核查 10 个 /api/ops/* 端点。 */
function checkEndpoints(root: string): VerificationRecord {
  const routerFile = path.join(root, OPS_ROUTER_FILE);
  const exists = existsSync(routerFile);
  let endpointCount = 0;
  if (exists) {
    try {
      const content = readFileSync(routerFile, 'utf-8');
      // 统计 /api/ops 路由定义
      const matches = content.match(/\/api\/ops\/[\w/]+/g);
      endpointCount = matches ? new Set(matches).size : 0;
    } catch {
      endpointCount = 0;
    }
  }
  const conclusion = exists && endpointCount >= 10 ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `文件存在=${exists}, 端点数=${endpointCount}`;
  return makeRecord('已完成-工作台-端点', conclusion, remark, routerFile);
}

/** 核查 26 份裁决产物数据源。 */
function checkDataSources(root: string): VerificationRecord {
  const auditDir = path.join(root, AUDIT_DIR);
  let count = 0;
  if (existsSync(auditDir)) {
    try {
      const entries = readdirSync(auditDir);
      count = entries.filter((f) => f.endsWith('.md') || f.endsWith('.mts') || f.endsWith('.mjs')).length;
    } catch {
      count = 0;
    }
  }
  const conclusion = count >= 26 ? '验证通过' : '待验证';
  const remark = conclusion === '验证通过' ? '无' : `数据源文件数=${count}`;
  return makeRecord('已完成-工作台-数据源', conclusion, remark, auditDir);
}

/**
 * 推演工作台验证器。核查五项工程要素的存在性。
 *
 * @param items 推演工作台类已完成项（来自解析器）
 * @param ctx 检查器上下文
 * @returns 五条 VerificationRecord
 */
export async function checkWorkbench(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // 路径解析（只读 forWrite=false）
  const jail = await resolveInSandboxAsync(ctx.sandboxRoot, '.', false, undefined, ctx.allowedDirs ? [...ctx.allowedDirs] : undefined);
  const root = jail.ok ? jail.absolutePath : ctx.sandboxRoot;
  if (!jail.ok) {
    throw new AppError('REPORT_PARSE_FAILED', `REPORT_PARSE_FAILED: sandbox 路径解析失败: ${jail.message}`);
  }

  // items 未直接用于核查（五要素核查基于仓库实证存在性），但保留形参以匹配接口
  void items;

  const records: VerificationRecord[] = [];
  records.push(checkFrontend(root));
  records.push(checkBackend(root));
  records.push(checkViews(root));
  records.push(checkEndpoints(root));
  records.push(checkDataSources(root));
  return records;
}
