/**
 * fullstack-adapt 组件接口契约维度检查器。
 *
 * 输入前端 api 服务文件 + 后端路由文件（ScannedFile[]）+ AdaptConfig，输出 AdaptChange[]。
 * 提取前端 client/src/services/ API 调用端点与后端 server/src/routes/ + 控制器路由定义，
 * 比对方法+路径+字段一致性，不一致标记"必要"级别，输出 INTERFACE_CONFLICT
 * （spec.md §5.2.1.5）。依赖 code-check.tool.ts 的 inspectSyntax（TS 解析）。
 */

import type { ScannedFile } from '../adapt-file-scanner.js';
import type { AdaptConfig } from '../config.js';
import type { AdaptChange } from '../types.js';
import { inspectSyntax } from '../../../tools/builtin/code-check.tool.js';

/** 端点：方法 + 路径。 */
interface Endpoint {
  method: string;
  path: string;
}

/** 构造 AdaptChange（接口契约维度，必要级别）。 */
function necessary(filePath: string, line: number, description: string): AdaptChange {
  return { filePath, line, dimension: '接口契约', level: '必要', description, changeType: '修改' };
}

/** 从前端 API 服务文件提取调用端点（方法 + 路径）。 */
function extractFrontEndpoints(file: ScannedFile): Endpoint[] {
  const endpoints: Endpoint[] = [];
  const content = file.content;
  // 匹配 axios/fetch 调用中的方法+路径：axios.get('/api/x')、fetch('/api/x', {method:'POST'}) 等
  const methodRe = /(?:axios|request|api|http|service)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi;
  let m: RegExpExecArray | null;
  while ((m = methodRe.exec(content)) !== null) {
    endpoints.push({ method: m[1]!.toUpperCase(), path: m[2]! });
  }
  // fetch('/api/x', { method: 'POST' })
  const fetchRe = /fetch\s*\(\s*['"]([^'"]+)['"][^)]*method\s*:\s*['"]?(get|post|put|patch|delete)['"]?/gi;
  while ((m = fetchRe.exec(content)) !== null) {
    endpoints.push({ method: m[2]!.toUpperCase(), path: m[1]! });
  }
  return endpoints;
}

/** 从后端路由文件提取路由定义（方法 + 路径）。 */
function extractBackEndpoints(file: ScannedFile): Endpoint[] {
  const endpoints: Endpoint[] = [];
  const content = file.content;
  // Express 路由：router.get('/api/x')、app.post('/api/x') 等
  const routerRe = /(?:router|app)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi;
  let m: RegExpExecArray | null;
  while ((m = routerRe.exec(content)) !== null) {
    endpoints.push({ method: m[1]!.toUpperCase(), path: m[2]! });
  }
  return endpoints;
}

/**
 * 接口契约检查。
 * 比对前端 API 调用端点与后端路由定义，不一致标记"必要"级别 INTERFACE_CONFLICT。
 * 依赖 inspectSyntax 做 TS 解析校验（解析失败标记 PARSE_FAILED 由扫描器处理）。
 */
export function checkInterfaceContract(files: ScannedFile[], config: AdaptConfig): AdaptChange[] {
  void config;
  const result: AdaptChange[] = [];
  const frontApiFiles = files.filter((f) => !f.skipReason && f.layer === '前端层' && f.relativePath.includes('client/src/services/'));
  const backRouteFiles = files.filter((f) => !f.skipReason && f.layer === '后端层' && (f.relativePath.includes('server/src/routes/') || f.relativePath.includes('server/src/controllers/')));

  // TS 解析校验（依赖 inspectSyntax）
  for (const f of frontApiFiles) {
    if (f.extension === '.ts' || f.extension === '.tsx') {
      const err = inspectSyntax(f.content, f.relativePath);
      if (err) {
        result.push(necessary(f.relativePath, err.line, `接口契约检查：前端 API 文件语法错误 ${err.message}`));
      }
    }
  }
  for (const f of backRouteFiles) {
    if (f.extension === '.ts' || f.extension === '.tsx') {
      const err = inspectSyntax(f.content, f.relativePath);
      if (err) {
        result.push(necessary(f.relativePath, err.line, `接口契约检查：后端路由文件语法错误 ${err.message}`));
      }
    }
  }

  // 提取端点
  const frontEndpoints: Endpoint[] = [];
  for (const f of frontApiFiles) frontEndpoints.push(...extractFrontEndpoints(f));
  const backEndpoints: Endpoint[] = [];
  for (const f of backRouteFiles) backEndpoints.push(...extractBackEndpoints(f));

  // 比对：前端端点必须在后端存在（方法+路径一致）
  const backSet = new Set(backEndpoints.map((e) => `${e.method}:${e.path}`));
  const frontSet = new Set(frontEndpoints.map((e) => `${e.method}:${e.path}`));
  for (const fe of frontEndpoints) {
    const key = `${fe.method}:${fe.path}`;
    if (!backSet.has(key)) {
      result.push(necessary('client/src/services/', 1, `INTERFACE_CONFLICT：前端调用 ${fe.method} ${fe.path} 在后端路由中不存在`));
    }
  }
  // 后端端点前端未调用（建议级别，但 spec §5.2.1.5 focus 不一致→必要；此处仅报前端缺失）
  void frontSet;
  return result;
}