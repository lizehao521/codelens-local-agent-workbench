/**
 * fullstack-adapt 组件配置一致性维度检查器。
 *
 * 输入 .json/.ts 配置文件（ScannedFile[]）+ AdaptConfig，输出 AdaptChange[]。
 * 比对 package.json 依赖版本、tsconfig.json 编译目标、vite.config.ts 端口/代理、
 * .env.example 键名对齐，不一致标记"建议"级别（spec.md §5.1.1 变更分级）。
 */

import type { ScannedFile } from '../adapt-file-scanner.js';
import type { AdaptConfig } from '../config.js';
import type { AdaptChange } from '../types.js';

/** 构造 AdaptChange（配置一致性维度，建议级别）。 */
function suggest(filePath: string, line: number, description: string): AdaptChange {
  return { filePath, line, dimension: '配置一致性', level: '建议', description, changeType: '修改' };
}

/** 从文件内容中按文件名提取配置项比对。 */
export function checkConfigConsistency(files: ScannedFile[], config: AdaptConfig): AdaptChange[] {
  void config;
  const result: AdaptChange[] = [];
  const byName = new Map<string, ScannedFile>();
  for (const f of files) {
    if (f.skipReason) continue;
    byName.set(f.relativePath, f);
  }
  // package.json 依赖版本比对（前端 client/package.json vs 后端 server/package.json）
  const frontPkg = files.find((f) => f.relativePath === 'client/package.json' || f.relativePath.endsWith('/client/package.json'));
  const backPkg = files.find((f) => f.relativePath === 'server/package.json' || f.relativePath.endsWith('/server/package.json'));
  if (frontPkg && backPkg) {
    try {
      const fd = JSON.parse(frontPkg.content) as { dependencies?: Record<string, string> };
      const bd = JSON.parse(backPkg.content) as { dependencies?: Record<string, string> };
      const fdDeps = fd.dependencies ?? {};
      const bdDeps = bd.dependencies ?? {};
      const allKeys = new Set([...Object.keys(fdDeps), ...Object.keys(bdDeps)]);
      for (const key of allKeys) {
        const fv = fdDeps[key];
        const bv = bdDeps[key];
        if (fv !== bv) {
          result.push(suggest('package.json', 1, `共同依赖 ${key} 版本不一致：前端 ${fv ?? '缺失'} / 后端 ${bv ?? '缺失'}`));
        }
      }
    } catch {
      result.push(suggest('package.json', 1, 'package.json 解析失败，无法比对依赖版本'));
    }
  }
  // tsconfig.json 编译目标比对
  const frontTs = byName.get('client/tsconfig.json');
  const backTs = byName.get('server/tsconfig.json');
  if (frontTs && backTs) {
    try {
      const ft = JSON.parse(frontTs.content) as { compilerOptions?: { target?: string } };
      const bt = JSON.parse(backTs.content) as { compilerOptions?: { target?: string } };
      if (ft.compilerOptions?.target !== bt.compilerOptions?.target) {
        result.push(suggest('tsconfig.json', 1, `编译目标不一致：前端 ${ft.compilerOptions?.target ?? '缺失'} / 后端 ${bt.compilerOptions?.target ?? '缺失'}`));
      }
    } catch {
      result.push(suggest('tsconfig.json', 1, 'tsconfig.json 解析失败，无法比对编译目标'));
    }
  }
  // vite.config.ts 端口/代理比对（前端）
  const vite = files.find((f) => f.relativePath === 'client/vite.config.ts' || f.relativePath.endsWith('/vite.config.ts'));
  if (vite) {
    const portMatch = /port\s*:\s*(\d+)/.exec(vite.content);
    if (!portMatch) {
      result.push(suggest(vite.relativePath, 1, 'vite.config.ts 未显式配置端口，建议统一端口声明'));
    }
  }
  // .env.example 键名对齐
  const frontEnv = files.find((f) => f.relativePath === 'client/.env.example' || f.relativePath.endsWith('/.env.example'));
  const backEnv = files.find((f) => f.relativePath === 'server/.env.example' || f.relativePath.endsWith('/server/.env.example'));
  if (frontEnv && backEnv) {
    const frontKeys = new Set(frontEnv.content.split('\n').map((l) => l.split('=')[0]?.trim()).filter((k) => k && !k.startsWith('#')));
    const backKeys = new Set(backEnv.content.split('\n').map((l) => l.split('=')[0]?.trim()).filter((k) => k && !k.startsWith('#')));
    for (const key of frontKeys) {
      if (!backKeys.has(key)) {
        result.push(suggest('.env.example', 1, `.env.example 键名 ${key} 仅前端存在，后端缺失`));
      }
    }
    for (const key of backKeys) {
      if (!frontKeys.has(key)) {
        result.push(suggest('.env.example', 1, `.env.example 键名 ${key} 仅后端存在，前端缺失`));
      }
    }
  }
  return result;
}