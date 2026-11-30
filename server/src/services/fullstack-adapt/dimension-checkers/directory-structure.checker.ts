/**
 * fullstack-adapt 组件目录结构维度检查器。
 *
 * 输入 ScannedFile[]（前端层/后端层文件清单）+ AdaptConfig，输出 AdaptChange[]。
 * 前端层校验 client/src 下 components/pages/hooks/services 分层；
 * 后端层校验 server/src 下 controllers/services/repositories/routes/middlewares 分层；
 * 缺失目录标记"必要"级别变更（spec.md §5.1.1 变更分级）。
 * 每个变更含 filePath/line/dimension/level/description/changeType（spec.md §6.2 数据约束）。
 */

import type { ScannedFile } from '../adapt-file-scanner.js';
import type { AdaptConfig, AdaptLevel, AdaptChangeType } from '../config.js';
import type { AdaptChange } from '../types.js';

/** 前端层必要目录（client/src 下）。 */
const FRONTEND_REQUIRED_DIRS = ['components', 'pages', 'hooks', 'services'];
/** 后端层必要目录（server/src 下）。 */
const BACKEND_REQUIRED_DIRS = ['controllers', 'services', 'repositories', 'routes', 'middlewares'];

/** 构造 AdaptChange。 */
function change(filePath: string, line: number, level: AdaptLevel, description: string, changeType: AdaptChangeType): AdaptChange {
  return { filePath, line, dimension: '目录结构', level, description, changeType };
}

/**
 * 目录结构检查。
 * 按层归属分组文件，校验必要目录是否存在；缺失标记"必要"级别。
 */
export function checkDirectoryStructure(files: ScannedFile[], config: AdaptConfig): AdaptChange[] {
  void config;
  const result: AdaptChange[] = [];
  // 按层分组，收集已存在的目录前缀
  const frontendDirs = new Set<string>();
  const backendDirs = new Set<string>();
  for (const f of files) {
    if (f.skipReason) continue;
    const parts = f.relativePath.split(/[\\/]/);
    // 第一段为层根（client/server），后续段为子目录
    if (f.layer === '前端层' && parts.length >= 3 && parts[0] === 'client' && parts[1] === 'src') {
      frontendDirs.add(parts[2]!);
    } else if (f.layer === '后端层' && parts.length >= 3 && parts[0] === 'server' && parts[1] === 'src') {
      backendDirs.add(parts[2]!);
    }
  }
  // 前端层缺失目录 → 必要
  for (const dir of FRONTEND_REQUIRED_DIRS) {
    if (!frontendDirs.has(dir)) {
      result.push(change(`client/src/${dir}/`, 1, '必要', `前端层缺失必要目录 client/src/${dir}`, '新增'));
    }
  }
  // 后端层缺失目录 → 必要
  for (const dir of BACKEND_REQUIRED_DIRS) {
    if (!backendDirs.has(dir)) {
      result.push(change(`server/src/${dir}/`, 1, '必要', `后端层缺失必要目录 server/src/${dir}`, '新增'));
    }
  }
  return result;
}