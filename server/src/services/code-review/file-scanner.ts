/**
 * code-review 组件全栈文件扫描器。
 *
 * 按五层（client/server/desktop/scripts/config）递归遍历审查范围，
 * 按扩展名分发到对应维度检查器，过滤不支持/过大/不存在的文件。
 * 路径解析经 resolveInSandboxAsync（沙箱 realpath 防逃逸，AUDIT-036）。
 *
 * 9 种支持类型：.ts/.tsx/.css/.html（client）、.ts/.js/.mjs/.cjs（server）、
 * .js/.cjs（desktop）、.js/.mjs（scripts）、.json/.json5（config）。
 * 层归属按路径前缀（client/、server/、desktop/、scripts/、config/）归类。
 */

import { readdir, stat, readFile } from 'node:fs/promises';
import { resolveInSandboxAsync } from '../../tools/builtin/path-jail.js';
import type { ReviewConfig } from './config.js';

/** 将 readonly string[] 转为 string[]（resolveInSandboxAsync 入参要求可变数组）。 */
function mutableDirs(arr: readonly string[] | undefined): string[] | undefined {
  return arr ? [...arr] : undefined;
}

/** code-review 审查层归属。 */
export type ReviewLayer = 'client' | 'server' | 'desktop' | 'scripts' | 'config';

/** 跳过原因。 */
export type SkipReason = 'FILE_NOT_FOUND' | 'UNSUPPORTED_FILE' | 'FILE_TOO_LARGE' | 'PARSE_FAILED';

/**
 * 扫描结果条目。正常文件带 content；被跳过的文件带 skipReason，content 为空串。
 * relativePath 为沙箱内相对路径（路径不可解析时回退为原始 scope）。
 */
export interface ScannedFile {
  relativePath: string;
  absolutePath: string;
  layer: ReviewLayer;
  extension: string;
  size: number;
  content: string;
  skipReason?: SkipReason;
}

/** 五层顺序（全栈级遍历顺序）。 */
const LAYERS = ['client', 'server', 'desktop', 'scripts', 'config'] as const;

/** 9 种支持扩展名。 */
const SUPPORTED_EXT = new Set([
  '.ts', '.tsx', '.css', '.html',
  '.js', '.mjs', '.cjs',
  '.json', '.json5',
]);

/** 扩展名 → 默认层归属（路径前缀不匹配五层时兜底）。 */
const EXT_DEFAULT_LAYER: Readonly<Record<string, ReviewLayer>> = {
  '.ts': 'client', '.tsx': 'client', '.css': 'client', '.html': 'client',
  '.js': 'server', '.mjs': 'server', '.cjs': 'server',
  '.json': 'config', '.json5': 'config',
};

/** path 的扩展名（小写，含点）。 */
function extOf(rel: string): string {
  const dot = rel.lastIndexOf('.');
  return dot >= 0 ? rel.slice(dot).toLowerCase() : '';
}

/** 按路径前缀判定层归属；前缀不匹配时按扩展名兜底。 */
function layerForRelativePath(rel: string): ReviewLayer {
  const first = rel.split(/[\\/]/)[0] ?? '';
  if ((LAYERS as readonly string[]).includes(first)) return first as ReviewLayer;
  return EXT_DEFAULT_LAYER[extOf(rel)] ?? 'config';
}

/** 构造跳过条目。 */
function skipped(rel: string, abs: string, layer: ReviewLayer, ext: string, size: number, reason: SkipReason): ScannedFile {
  return { relativePath: rel, absolutePath: abs, layer, extension: ext, size, content: '', skipReason: reason };
}

/** 扫描单个已解析文件：存在性/大小/扩展名过滤，读取内容。 */
async function scanOneFile(rel: string, abs: string, config: ReviewConfig): Promise<ScannedFile> {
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
async function walkDir(absDir: string, prefix: string, config: ReviewConfig, acc: ScannedFile[]): Promise<void> {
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

/** 全栈级：遍历 client/server/desktop/scripts/config 五层。 */
async function scanFullStack(
  sandboxRoot: string,
  allowedDirs: readonly string[] | undefined,
  config: ReviewConfig,
): Promise<ScannedFile[]> {
  const acc: ScannedFile[] = [];
  for (const layer of LAYERS) {
    const jail = await resolveInSandboxAsync(sandboxRoot, layer, false, undefined, mutableDirs(allowedDirs));
    if (!jail.ok) continue;
    let stats;
    try {
      stats = await stat(jail.absolutePath);
    } catch {
      continue;
    }
    if (!stats.isDirectory()) continue;
    await walkDir(jail.absolutePath, layer, config, acc);
  }
  return acc;
}

/**
 * 全栈文件扫描入口。
 *
 * - 文件级：直接解析单文件路径
 * - 目录级：递归遍历目录，按扩展名分发
 * - 全栈级：遍历 client/、server/、desktop/、scripts/、config/ 五层
 * 所有路径经 resolveInSandboxAsync 沙箱解析；>1MB / 不支持 / 不存在文件标记跳过。
 */
export async function scanFiles(
  scope: string,
  granularity: '文件级' | '目录级' | '全栈级',
  sandboxRoot: string,
  allowedDirs: readonly string[] | undefined,
  config: ReviewConfig,
): Promise<ScannedFile[]> {
  if (granularity === '全栈级') {
    return scanFullStack(sandboxRoot, allowedDirs, config);
  }
  const jail = await resolveInSandboxAsync(sandboxRoot, scope, false, undefined, mutableDirs(allowedDirs));
  if (!jail.ok) {
    return [skipped(scope, scope, layerForRelativePath(scope), extOf(scope), 0, 'FILE_NOT_FOUND')];
  }
  if (granularity === '文件级') {
    return [await scanOneFile(jail.sandboxRelative, jail.absolutePath, config)];
  }
  // 目录级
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