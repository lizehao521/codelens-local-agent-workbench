/**
 * fullstack-adapt 组件依赖对齐维度检查器。
 *
 * 输入 package.json（ScannedFile[]）+ AdaptConfig，输出 AdaptChange[]。
 * 比对前后端 package.json 依赖清单（共同依赖版本一致性、前后端特有依赖完整性），
 * 缺失依赖标记"建议"级别（spec.md §5.1.1 变更分级）。
 */

import type { ScannedFile } from '../adapt-file-scanner.js';
import type { AdaptConfig } from '../config.js';
import type { AdaptChange } from '../types.js';

/** 构造 AdaptChange（依赖对齐维度，建议级别）。 */
function suggest(filePath: string, line: number, description: string): AdaptChange {
  return { filePath, line, dimension: '依赖对齐', level: '建议', description, changeType: '新增' };
}

/** 依赖对齐检查。 */
export function checkDependencyAlignment(files: ScannedFile[], config: AdaptConfig): AdaptChange[] {
  void config;
  const result: AdaptChange[] = [];
  const frontPkg = files.find((f) => !f.skipReason && (f.relativePath === 'client/package.json' || f.relativePath.endsWith('/client/package.json')));
  const backPkg = files.find((f) => !f.skipReason && (f.relativePath === 'server/package.json' || f.relativePath.endsWith('/server/package.json')));
  if (!frontPkg || !backPkg) {
    if (!frontPkg) result.push(suggest('client/package.json', 1, '前端 package.json 缺失，无法比对依赖对齐'));
    if (!backPkg) result.push(suggest('server/package.json', 1, '后端 package.json 缺失，无法比对依赖对齐'));
    return result;
  }
  try {
    const fd = JSON.parse(frontPkg.content) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const bd = JSON.parse(backPkg.content) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const fdDeps = { ...fd.dependencies, ...fd.devDependencies };
    const bdDeps = { ...bd.dependencies, ...bd.devDependencies };
    const allKeys = new Set([...Object.keys(fdDeps), ...Object.keys(bdDeps)]);
    for (const key of allKeys) {
      const fv = fdDeps[key];
      const bv = bdDeps[key];
      // 共同依赖版本一致性
      if (fv !== undefined && bv !== undefined && fv !== bv) {
        result.push(suggest('package.json', 1, `共同依赖 ${key} 版本不一致：前端 ${fv} / 后端 ${bv}`));
      }
      // 前端特有依赖完整性（后端缺失）
      if (fv !== undefined && bv === undefined) {
        result.push(suggest('server/package.json', 1, `前端特有依赖 ${key} 后端缺失，建议对齐`));
      }
      // 后端特有依赖完整性（前端缺失）
      if (bv !== undefined && fv === undefined) {
        result.push(suggest('client/package.json', 1, `后端特有依赖 ${key} 前端缺失，建议对齐`));
      }
    }
  } catch {
    result.push(suggest('package.json', 1, 'package.json 解析失败，无法比对依赖对齐'));
  }
  return result;
}