/**
 * fullstack-adapt 组件全栈工程文件扫描器。
 *
 * 按两层（前端层/后端层）递归遍历适配范围，按扩展名分发到对应维度检查器，
 * 过滤不支持/过大/不存在的文件。
 * 路径解析经 resolveInSandboxAsync（沙箱 realpath 防逃逸，AUDIT-036）。
 *
 * 10 种支持类型：前端层 .ts/.tsx/.css/.html/.json，后端层 .ts/.js/.mjs/.cjs/.json
 * （.json 两层共用，去重后 10 种，覆盖 spec.md §4.5 兼容性 5+5 种）。
 * 层归属按路径前缀（client/ → 前端层，server/ → 后端层）判定，不匹配按扩展名兜底。
 */

import { readdir, stat, readFile } from 'node:fs/promises';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import type { AdaptConfig } from './config.js';

/** 将 readonly string[] 转为 string[]（resolveInSandboxAsync 入参要求可变数组）。 */
function mutableDirs(arr: readonly string[] | undefined): string[] | undefined {
  return arr ? [...arr] : undefined;
}

/** 适配层归属。 */
export type AdaptLayer = '前端层' | '后端层';

/** 跳过原因（对应 spec.md §5.1.3 四种异常）。 */
export type SkipReason = 'FILE_NOT_FOUND' | 'UNSUPPORTED_FILE' | 'FILE_TOO_LARGE' | 'PARSE_FAILED';

/**
 * 扫描结果条目。正常文件带 content；被跳过的文件带 skipReason，content 为空串。
 * relativePath 为沙箱内相对路径（路径不可解析时回退为原始 scope）。
 */
export interface ScannedFile {
  relativePath: string;
  absolutePath: string;
  layer: AdaptLayer;
  extension: string;
  size: number;
  content: string;
  skipReason?: SkipReason;
}

/** 两层顺序（全栈级遍历顺序）。 */
const LAYERS = ['前端层', '后端层'] as const;

/** 前端层目录前缀 → 前端层。 */
const FRONTEND_PREFIXES = ['client/', 'client\\'];
/** 后端层目录前缀 → 后端层。 */
const BACKEND_PREFIXES = ['server/', 'server\\'];

/** 10 种支持扩展名（前端 5 + 后端 5，.json 共用）。 */
const SUPPORTED_EXT = new Set([
  '.ts', '.tsx', '.css', '.html', '.json',
  '.js', '.mjs', '.cjs',
]);

/** 扩展名 → 默认层归属（路径前缀不匹配时兜底）。 */
const EXT_DEFAULT_LAYER: Readonly<Record<string, AdaptLayer>> = {
  '.tsx': '前端层', '.css': '前端层', '.html': '前端层',
  '.ts': '前端层',
  '.json': '前端层',
  '.js': '后端层', '.mjs': '后端层', '.cjs': '后端层',
};

/** path 的扩展名（小写，含点）。 */
function extOf(rel: string): string {
  const dot = rel.lastIndexOf('.');
  return dot >= 0 ? rel.slice(dot).toLowerCase() : '';
}

/** 按路径前缀判定层归属；前缀不匹配时按扩展名兜底。 */
function layerForRelativePath(rel: string): AdaptLayer {
  const lower = rel.toLowerCase();
  for (const p of FRONTEND_PREFIXES) {
    if (lower.startsWith(p)) return '前端层';
  }
  for (const p of BACKEND_PREFIXES) {
    if (lower.startsWith(p)) return '后端层';
  }
  return EXT_DEFAULT_LAYER[extOf(rel)] ?? '后端层';
}

/** 构造跳过条目。 */
function skipped(rel: string, abs: string, layer: AdaptLayer, ext: string, size: number, reason: SkipReason): ScannedFile {
  return { relativePath: rel, absolutePath: abs, layer, extension: ext, size, content: '', skipReason: reason };
}

/** 扫描单个已解析文件：存在性/大小/扩展名过滤，读取内容。 */
async function scanOneFile(rel: string, abs: string, config: AdaptConfig): Promise<ScannedFile> {
  const ext = extOf(rel);
  const layer = layerForRelativePath(rel);
  let stats;
  try {
    stats = await stat(abs);
  } catch {
    return skipped(rel, abs, layer, ext, 0, 'FILE_NOT_FOUND');
  }
  if (!stats.isFile()) {
    return skipped(rel, abs, layer, ext, stats.size, 'UNSUPPORTED_FILE');
  }
  const size = stats.size;
  if (size > config.maxFileBytes) {
    return skipped(rel, abs, layer, ext, size, 'FILE_TOO_LARGE');
  }
  if (!SUPPORTED_EXT.has(ext)) {
    return skipped(rel, abs, layer, ext, size, 'UNSUPPORTED_FILE');
  }
  let content: string;
  try {
    content = await readFile(abs, 'utf8');
  } catch {
    return skipped(rel, abs, layer, ext, size, 'FILE_NOT_FOUND');
  }
  return { relativePath: rel, absolutePath: abs, layer, extension: ext, size, content };
}

/** 递归遍历目录（跳过软链，不跟随）。 */
async function walkDir(absDir: string, prefix: string, config: AdaptConfig, acc: ScannedFile[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = `${absDir}/${entry.name}`;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      await walkDir(abs, rel, config, acc);
    } else if (entry.isFile()) {
      acc.push(await scanOneFile(rel, abs, config));
    }
  }
}

/** 全栈级：遍历 client/（前端层）+ server/（后端层）两层。 */
async function scanFullStack(
  sandboxRoot: string,
  allowedDirs: readonly string[] | undefined,
  config: AdaptConfig,
): Promise<ScannedFile[]> {
  const acc: ScannedFile[] = [];
  // 前端层：client 目录
  const frontJail = await resolveInSandboxAsync(sandboxRoot, 'client', false, undefined, mutableDirs(allowedDirs));
  if (frontJail.ok) {
    let stats;
    try {
      stats = await stat(frontJail.absolutePath);
    } catch {
      stats = undefined;
    }
    if (stats?.isDirectory()) await walkDir(frontJail.absolutePath, 'client', config, acc);
  }
  // 后端层：server 目录
  const backJail = await resolveInSandboxAsync(sandboxRoot, 'server', false, undefined, mutableDirs(allowedDirs));
  if (backJail.ok) {
    let stats;
    try {
      stats = await stat(backJail.absolutePath);
    } catch {
      stats = undefined;
    }
    if (stats?.isDirectory()) await walkDir(backJail.absolutePath, 'server', config, acc);
  }
  return acc;
}

/**
 * 全栈文件扫描入口。
 *
 * - 前端层：直接解析 client 下文件/目录
 * - 后端层：直接解析 server 下文件/目录
 * - 全栈级：遍历 client/、server/ 两层
 * 所有路径经 resolveInSandboxAsync 沙箱解析；>maxFileBytes / 不支持 / 不存在文件标记跳过。
 *
 * @param scope 适配范围（沙箱内相对路径或授权目录内绝对路径）
 * @param granularity 前端层/后端层/全栈
 * @param sandboxRoot 沙箱根
 * @param allowedDirs 沙箱外授权目录白名单
 * @param config 适配配置（含 maxFileBytes）
 */
export async function scanFiles(
  scope: string,
  granularity: '前端层' | '后端层' | '全栈',
  sandboxRoot: string,
  allowedDirs: readonly string[] | undefined,
  config: AdaptConfig,
): Promise<ScannedFile[]> {
  if (granularity === '全栈') {
    return scanFullStack(sandboxRoot, allowedDirs, config);
  }
  // 前端层/后端层：scope 为层根目录或文件
  const jail = await resolveInSandboxAsync(sandboxRoot, scope, false, undefined, mutableDirs(allowedDirs));
  if (!jail.ok) {
    return [skipped(scope, scope, layerForRelativePath(scope), extOf(scope), 0, 'FILE_NOT_FOUND')];
  }
  let stats;
  try {
    stats = await stat(jail.absolutePath);
  } catch {
    return [skipped(jail.sandboxRelative, jail.absolutePath, layerForRelativePath(jail.sandboxRelative), extOf(jail.sandboxRelative), 0, 'FILE_NOT_FOUND')];
  }
  if (!stats.isDirectory()) {
    // scope 指向一个文件而非目录：按单文件处理
    return [await scanOneFile(jail.sandboxRelative, jail.absolutePath, config)];
  }
  const acc: ScannedFile[] = [];
  await walkDir(jail.absolutePath, jail.sandboxRelative, config, acc);
  return acc;
}