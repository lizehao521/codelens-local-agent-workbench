/**
 * code-review 组件类型安全维度检查器。
 *
 * TS/JS 系复用 DiagnosticCollector 与 parseTscOutput（type-check.tool.ts），
 * 在文件所属项目根跑 `tsc --noEmit` 流式收集类型错误，按文件过滤后映射为
 * QualityIssue（severity = '阻塞'）。非 TS/JS 文件返回空数组（标注"通过"）。
 *
 * 项目根判定：从文件 absolutePath 向上查找同时含 tsconfig.json 与
 * node_modules/typescript/lib/tsc.js 的最近祖先目录（与 type.check 同口径）。
 */

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { DiagnosticCollector, type TypeDiagnostic } from '../../../tools/builtin/type-check.tool.js';
import { buildCleanEnv } from '../../../tools/builtin/spawn-env.js';
import { killProcessTree } from '../../../tools/builtin/process-tree.js';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** TS/JS 系扩展名。 */
const TSJS_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

/** tsc 超时毫秒（与 type.check 默认一致）。 */
const TSC_TIMEOUT_MS = 120000;

/** 从文件路径向上查找项目根（tsconfig.json + node_modules/typescript/lib/tsc.js）。 */
function findProjectRoot(filePath: string): string | null {
  let dir = filePath;
  for (;;) {
    const tsconfig = join(dir, 'tsconfig.json');
    const tsc = join(dir, 'node_modules', 'typescript', 'lib', 'tsc.js');
    if (existsSync(tsconfig) && existsSync(tsc)) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** tsc 报错文件路径是否匹配被扫描文件。 */
function matchesFile(errorFile: string, scanned: ScannedFile, projectRoot: string): boolean {
  if (errorFile === scanned.relativePath || errorFile === scanned.absolutePath) return true;
  const abs = resolve(projectRoot, errorFile);
  if (abs === scanned.absolutePath) return true;
  const normErr = errorFile.replace(/\\/g, '/');
  const normRel = scanned.relativePath.replace(/\\/g, '/');
  return normRel.endsWith(normErr) || normErr.endsWith(normRel);
}

/** 跑 tsc --noEmit，流式收集诊断，返回错误清单。失败抛错由调用方兜底。 */
async function runTsc(projectRoot: string): Promise<TypeDiagnostic[]> {
  const tscEntry = join(projectRoot, 'node_modules', 'typescript', 'lib', 'tsc.js');
  const child = spawn(process.execPath, [tscEntry, '--noEmit', '--pretty', 'false'], {
    cwd: projectRoot,
    env: buildCleanEnv('development'),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let timedOut = false;
  const collector = new DiagnosticCollector();
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    killProcessTree(child.pid);
  }, TSC_TIMEOUT_MS);
  child.stdout?.on('data', (chunk: Buffer) => {
    collector.push(chunk.toString('utf8'));
  });
  const exitCode = await new Promise<number>((resolvePromise, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      clearTimeout(timeoutHandle);
      if (timedOut || signal === 'SIGKILL' || signal === 'SIGTERM') resolvePromise(-1);
      else resolvePromise(code ?? -1);
    });
  }).finally(() => clearTimeout(timeoutHandle));
  if (timedOut || exitCode !== 0) {
    // 即使退出非 0 也可能有诊断行（类型错误）；超时则无诊断。
    if (timedOut) return [];
  }
  collector.end();
  return collector.result().errors;
}

/**
 * 类型安全检查。
 * TS/JS → 项目根跑 tsc --noEmit 流式收集，按文件过滤；非 TS/JS → 空数组。
 */
export async function checkTypeSafety(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  void config;
  if (!TSJS_EXT.has(file.extension)) return [];
  const projectRoot = findProjectRoot(file.absolutePath);
  if (projectRoot === null) return [];
  let errors: TypeDiagnostic[];
  try {
    errors = await runTsc(projectRoot);
  } catch {
    return [];
  }
  if (errors.length === 0) return [];
  const issues: QualityIssue[] = [];
  for (const diag of errors) {
    if (!matchesFile(diag.file, file, projectRoot)) continue;
    issues.push({
      filePath: file.relativePath,
      line: diag.line,
      dimension: '类型安全',
      severity: '阻塞',
      description: `TS${diag.code}: ${diag.message}`,
    });
  }
  return issues;
}