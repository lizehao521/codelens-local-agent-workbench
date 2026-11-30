/**
 * fullstack-adapt 组件路由映射维度检查器。
 *
 * 输入前端路由文件 + 后端路由文件（ScannedFile[]）+ AdaptConfig，输出 AdaptChange[]。
 * 前端 React Router 约定式路由（spec.md §4.5.3）与后端 Express 路由（spec.md §4.5.4）
 * 映射比对（路由路径唯一性、前后端路径前缀对齐），冲突标记 ROUTE_CONFLICT
 * （spec.md §5.2.3.2）。依赖 inspectSyntax。
 */

import type { ScannedFile } from '../adapt-file-scanner.js';
import type { AdaptConfig } from '../config.js';
import type { AdaptChange } from '../types.js';
import { inspectSyntax } from '../../../tools/builtin/code-check.tool.js';

/** 构造 AdaptChange（路由映射维度，必要级别）。 */
function necessary(filePath: string, line: number, description: string): AdaptChange {
  return { filePath, line, dimension: '路由映射', level: '必要', description, changeType: '修改' };
}

/** 从前端路由文件提取 React Router 约定式路由路径。 */
function extractFrontRoutes(file: ScannedFile): string[] {
  const routes: string[] = [];
  const content = file.content;
  // React Router 约定式路由：path='...' 在 <Route> 或 createBrowserRouter 配置中
  const routeRe = /path\s*=\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = routeRe.exec(content)) !== null) {
    routes.push(m[1]!);
  }
  return routes;
}

/** 从后端路由文件提取 Express 路由路径。 */
function extractBackRoutes(file: ScannedFile): string[] {
  const routes: string[] = [];
  const content = file.content;
  // Express 路由：router.get('/api/x')、app.use('/api/x') 等
  const routeRe = /(?:router|app)\s*\.\s*(?:get|post|put|patch|delete|use)\s*\(\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = routeRe.exec(content)) !== null) {
    routes.push(m[1]!);
  }
  return routes;
}

/**
 * 路由映射检查。
 * 比对前端 React Router 路由与后端 Express 路由：路径唯一性、前后端路径前缀对齐。
 * 冲突标记 ROUTE_CONFLICT。依赖 inspectSyntax。
 */
export function checkRouteMapping(files: ScannedFile[], config: AdaptConfig): AdaptChange[] {
  void config;
  const result: AdaptChange[] = [];
  const frontRouteFiles = files.filter((f) => !f.skipReason && f.layer === '前端层' && (f.relativePath.includes('client/src/pages/') || f.relativePath.includes('client/src/router') || f.relativePath.includes('client/src/App.') || f.relativePath.includes('routes')));
  const backRouteFiles = files.filter((f) => !f.skipReason && f.layer === '后端层' && (f.relativePath.includes('server/src/routes/') || f.relativePath.includes('server/src/controllers/')));

  // TS 解析校验（依赖 inspectSyntax）
  for (const f of frontRouteFiles) {
    if (f.extension === '.ts' || f.extension === '.tsx') {
      const err = inspectSyntax(f.content, f.relativePath);
      if (err) result.push(necessary(f.relativePath, err.line, `路由映射检查：前端路由文件语法错误 ${err.message}`));
    }
  }
  for (const f of backRouteFiles) {
    if (f.extension === '.ts' || f.extension === '.tsx') {
      const err = inspectSyntax(f.content, f.relativePath);
      if (err) result.push(necessary(f.relativePath, err.line, `路由映射检查：后端路由文件语法错误 ${err.message}`));
    }
  }

  // 提取路由
  const frontRoutes: string[] = [];
  for (const f of frontRouteFiles) frontRoutes.push(...extractFrontRoutes(f));
  const backRoutes: string[] = [];
  for (const f of backRouteFiles) backRoutes.push(...extractBackRoutes(f));

  // 前端路由路径唯一性
  const frontSeen = new Map<string, number>();
  for (const r of frontRoutes) {
    frontSeen.set(r, (frontSeen.get(r) ?? 0) + 1);
  }
  for (const [r, count] of frontSeen) {
    if (count > 1) {
      result.push(necessary('client/src/', 1, `ROUTE_CONFLICT：前端路由路径 ${r} 重复 ${count} 次，路径必须唯一`));
    }
  }
  // 前后端路径前缀对齐：前端路由与后端路由应共享 /api 前缀或对齐
  const frontApiPrefix = frontRoutes.find((r) => r.startsWith('/api'));
  const backApiPrefix = backRoutes.find((r) => r.startsWith('/api'));
  if (frontApiPrefix && !backApiPrefix) {
    result.push(necessary('server/src/routes/', 1, `ROUTE_CONFLICT：前端路由使用 /api 前缀但后端无对应 /api 路由`));
  }
  if (!frontApiPrefix && backApiPrefix) {
    result.push(necessary('client/src/', 1, `ROUTE_CONFLICT：后端路由使用 /api 前缀但前端无对应 /api 路由`));
  }
  return result;
}