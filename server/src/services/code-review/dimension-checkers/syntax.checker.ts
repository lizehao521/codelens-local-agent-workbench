/**
 * code-review 组件语法正确性维度检查器。
 *
 * TS/JS 系复用 inspectSyntax（code-check.tool.ts 的纯函数，ts.createSourceFile
 * 解析取 parseDiagnostics）；CSS 用轻量花括号匹配；HTML 用标签栈匹配；
 * JSON/JSON5 用 JSON.parse 尝试解析并定位行号。
 * 语法错误 severity = '阻塞'。非支持类型返回空数组（由扫描器已过滤）。
 */

import ts from 'typescript';
import { inspectSyntax } from '../../../tools/builtin/code-check.tool.js';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** TS/JS 系扩展名（inspectSyntax 覆盖范围）。 */
const TSJS_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

/** 0-based offset → 1-based 行号。 */
function lineOfOffset(src: string, offset: number): number {
  return src.slice(0, offset).split('\n').length;
}

/** CSS 花括号匹配检测；返回首个错误或 null。 */
function checkCss(src: string): { line: number; message: string } | null {
  let depth = 0;
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const ch of line) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth < 0) return { line: i + 1, message: 'CSS 右花括号无匹配的左花括号' };
      }
    }
  }
  if (depth > 0) return { line: lines.length, message: 'CSS 左花括号未闭合' };
  return null;
}

/** HTML 标签栈匹配检测；返回首个错误或 null。 */
function checkHtml(src: string): { line: number; message: string } | null {
  const VOID = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>])*)\/?>/g;
  const stack: Array<{ tag: string; line: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(src)) !== null) {
    const isClose = m[1] === '/';
    const tag = m[2]!.toLowerCase();
    const selfClose = m[0]!.endsWith('/>');
    const line = lineOfOffset(src, m.index);
    if (isClose) {
      const top = stack.pop();
      if (!top) return { line, message: `HTML 闭合标签 </${tag}> 无匹配的开标签` };
      if (top.tag !== tag) return { line, message: `HTML 标签嵌套不匹配：期望 </${top.tag}>，实际 </${tag}>` };
    } else if (!selfClose && !VOID.has(tag)) {
      stack.push({ tag, line });
    }
  }
  if (stack.length > 0) {
    const top = stack[0]!;
    return { line: top.line, message: `HTML 开标签 <${top.tag}> 未闭合` };
  }
  return null;
}

/** JSON/JSON5 解析检测；返回首个错误或 null。 */
function checkJson(src: string): { line: number; message: string } | null {
  try {
    JSON.parse(src);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const posMatch = /position\s+(\d+)/i.exec(msg);
    let line = 1;
    if (posMatch) {
      const pos = parseInt(posMatch[1]!, 10);
      line = lineOfOffset(src, pos);
    }
    return { line, message: `JSON 解析错误：${msg}` };
  }
}

/** 构造 QualityIssue（语法维度，阻塞）。 */
function issue(file: ScannedFile, line: number, message: string): QualityIssue {
  return { filePath: file.relativePath, line, dimension: '语法正确性', severity: '阻塞', description: message };
}

/**
 * 语法正确性检查。
 * TS/JS → inspectSyntax；CSS → 花括号匹配；HTML → 标签栈；JSON/JSON5 → JSON.parse。
 */
export async function checkSyntax(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  const ext = file.extension;
  if (TSJS_EXT.has(ext)) {
    void config;
    const info = inspectSyntax(file.content, file.relativePath);
    if (info !== null) return [issue(file, info.line, `语法错误：${info.message}`)];
    return [];
  }
  if (ext === '.css') {
    const err = checkCss(file.content);
    return err ? [issue(file, err.line, err.message)] : [];
  }
  if (ext === '.html') {
    const err = checkHtml(file.content);
    return err ? [issue(file, err.line, err.message)] : [];
  }
  if (ext === '.json' || ext === '.json5') {
    const err = checkJson(file.content);
    return err ? [issue(file, err.line, err.message)] : [];
  }
  return [];
}