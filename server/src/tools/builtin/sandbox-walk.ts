/** Shared sandbox walker for code.search and fs.glob. */

import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

/** Directories that must be skipped during traversal. */
export const SKIP_DIRS = ['node_modules', 'dist', 'coverage', '.git'] as const;

/** Maximum traversal depth (软上限：超过后仍继续展开，见 HARD_DEPTH_LIMIT). */
export const MAX_DEPTH = 8;

/**
 * 绝对遍历深度上限。默认深度只是软限制：比 MAX_DEPTH 更深的匹配文件依然会被列出，
 * 直到触达本上限。触达时置位 depthTruncated，调用方可通过 wasDepthTruncated()
 * 得知「结果可能不完整」，不会静默丢弃。
 */
export const HARD_DEPTH_LIMIT = 64;

let depthTruncated = false;

/** 上一次（或当前）遍历是否因深度上限被截断（显式信号，替代静默丢弃）。 */
export function wasDepthTruncated(): boolean {
  return depthTruncated;
}

/** 清空深度截断标志，供调用方在开始新一轮遍历前重置。 */
export function resetDepthTruncation(): void {
  depthTruncated = false;
}

/** Maximum file size for code.search (1 MiB). */
export const MAX_FILE_SIZE = 1024 * 1024;

/**
 * Check if a directory name should be skipped.
 */
export function shouldSkipDir(name: string): boolean {
  return SKIP_DIRS.includes(name as (typeof SKIP_DIRS)[number]);
}

/**
 * Check if a file should be skipped (binary or too large).
 * Returns true if the file should be skipped.
 */
export async function shouldSkipFile(filePath: string): Promise<boolean> {
  try {
    const stats = await stat(filePath);
    if (stats.size > MAX_FILE_SIZE) {
      return true;
    }
    // Check for binary content (null byte)
    const { readFile } = await import('node:fs/promises');
    const buffer = await readFile(filePath, { encoding: null });
    return buffer.includes(0x00);
  } catch {
    return true; // Skip on any error
  }
}

/**
 * Walk a directory tree, yielding file paths relative to the sandbox root.
 * Does not follow symlinks.
 * 
 * @param rootDir - The directory to start walking from
 * @param sandboxRoot - The sandbox root for computing relative paths
 * @param options - Options for the walk
 * @param options.maxDepth - Maximum depth (default: MAX_DEPTH)
 * @param options.glob - Optional RegExp to filter files by basename (for code.search)
 * @param options.skipDirs - Directories to skip (default: SKIP_DIRS)
 */
export async function* walkFiles(
  rootDir: string,
  sandboxRoot: string,
  options: {
    maxDepth?: number;
    glob?: RegExp;
    skipDirs?: readonly string[];
  } = {}
): AsyncGenerator<string> {
  const { glob, skipDirs = SKIP_DIRS } = options;

  // MAX_DEPTH 只作为文档化的「期望深度」，不再是硬截断点：
  // 未显式指定 maxDepth 时按 HARD_DEPTH_LIMIT 继续展开，保证比 MAX_DEPTH 更深的
  // 文件不会被静默丢弃；一旦真的触达上限，置位 depthTruncated 给出显式信号。
  const depthLimit = options.maxDepth !== undefined ? options.maxDepth : HARD_DEPTH_LIMIT;
  depthTruncated = false;

  // Windows 的 tmpdir 常是 8.3 短路径（ADMINI~1），而 path-jail 的 realpath 返回长路径
  // （Administrator）。两者直接做 path.relative 会算出 ../../../../../Administrator/...。
  // 统一归一化到同一 realpath 形式，保证返回的是沙箱相对路径。
  const realRoot = await realpath(rootDir).catch(() => path.resolve(rootDir));
  const realSandbox = await realpath(sandboxRoot).catch(() => path.resolve(sandboxRoot));

  async function* walk(currentDir: string, depth: number): AsyncGenerator<string> {
    if (depth > depthLimit) {
      // 触达绝对深度上限：不再展开，但必须留下显式信号（禁止静默丢弃）。
      depthTruncated = true;
      return;
    }
    
    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return; // Skip unreadable directories
    }
    
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      
      // Skip symlinks entirely (don't follow them)
      if (entry.isSymbolicLink()) {
        continue;
      }
      
      if (entry.isDirectory()) {
        if (skipDirs.includes(entry.name)) {
          continue;
        }
        yield* walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        // Check glob pattern against basename (for code.search)
        if (glob && !glob.test(entry.name)) {
          continue;
        }
        // Return path relative to sandbox root
        const relativePath = path.relative(realSandbox, fullPath).replace(/\\/g, '/');
        yield relativePath;
      }
    }
  }
  
  yield* walk(realRoot, 0);
}