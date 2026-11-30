/**
 * code-review 组件代码风格维度检查器。
 *
 * 规则引擎，按文件类型加载风格规则集：
 * - 缩进一致性（tab vs space 混用）
 * - 行长度超阈值（默认 120 字符）
 * - 尾随空格
 * - 命名约定（TS/JS：camelCase 变量、PascalCase 类、UPPER_CASE 常量）
 * - 多余空行（连续空行 > 1）
 * - 文件末尾缺少换行
 * 风格问题 severity = '建议'。非代码文件（.json/.json5）返回空数组。
 */

import ts from 'typescript';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** 适用风格检查的扩展名（排除 config 的 .json/.json5）。 */
const STYLE_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs', '.css', '.html']);

/** TS/JS 系扩展名（命名约定规则适用）。 */
const TSJS_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

/** 行长度默认阈值。 */
const MAX_LINE_LENGTH = 120;

/** 构造 QualityIssue（风格维度，建议）。 */
function issue(file: ScannedFile, line: number, rule: string, message: string): QualityIssue {
  return { filePath: file.relativePath, line, dimension: '代码风格', severity: '建议', description: `[${rule}] ${message}` };
}

/** 缩进一致性：检测 tab/space 混用。 */
function checkIndent(lines: string[], file: ScannedFile, issues: QualityIssue[]): void {
  let dominant: 'tab' | 'space' | null = null;
  for (const line of lines) {
    if (line.trim() === '') continue;
    const lead = line[0]!;
    if (lead === '\t') { if (dominant === null) dominant = 'tab'; }
    else if (lead === ' ') { if (dominant === null) dominant = 'space'; }
    if (dominant !== null) break;
  }
  if (dominant === null) return;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === '') continue;
    const lead = line[0]!;
    if (lead === '\t' && dominant === 'space') issues.push(issue(file, i + 1, '缩进混用', '缩进使用了 Tab，文件主体使用空格'));
    else if (lead === ' ' && dominant === 'tab') issues.push(issue(file, i + 1, '缩进混用', '缩进使用了空格，文件主体使用 Tab'));
  }
}

/** 行长度检测。 */
function checkLineLength(lines: string[], file: ScannedFile, issues: QualityIssue[]): void {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length > MAX_LINE_LENGTH) {
      issues.push(issue(file, i + 1, '行长度超限', `行长度 ${line.length} 超过阈值 ${MAX_LINE_LENGTH}`));
    }
  }
}

/** 尾随空格检测。 */
function checkTrailingWhitespace(lines: string[], file: ScannedFile, issues: QualityIssue[]): void {
  for (let i = 0; i < lines.length; i++) {
    if (/[ \t]$/.test(lines[i]!)) {
      issues.push(issue(file, i + 1, '尾随空格', '行尾有多余空格或制表符'));
    }
  }
}

/** 多余空行检测（连续空行 > 1）。 */
function checkConsecutiveBlank(lines: string[], file: ScannedFile, issues: QualityIssue[]): void {
  let blankRun = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.trim() === '') {
      blankRun += 1;
      if (blankRun > 1) issues.push(issue(file, i + 1, '多余空行', '连续空行超过 1 行'));
    } else {
      blankRun = 0;
    }
  }
}

/** 文件末尾缺少换行检测。 */
function checkFinalNewline(content: string, lines: string[], file: ScannedFile, issues: QualityIssue[]): void {
  if (content.length > 0 && !content.endsWith('\n')) {
    issues.push(issue(file, lines.length, '缺少末尾换行', '文件末尾缺少换行符'));
  }
}

/** 是否 UPPER_SNAKE_CASE 常量名。 */
function isUpperSnake(name: string): boolean {
  return /^[A-Z][A-Z0-9_]*$/.test(name);
}

/** 是否 camelCase 名。 */
function isCamelCase(name: string): boolean {
  return /^[a-z][a-zA-Z0-9]*$/.test(name);
}

/** 是否 PascalCase 名。 */
function isPascalCase(name: string): boolean {
  return /^[A-Z][a-zA-Z0-9]*$/.test(name);
}

/** 0-based offset → 1-based 行号。 */
function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

/** 声明节点是否有 export 修饰符。 */
function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (!modifiers) return false;
  return modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

/** 命名约定检测（仅 TS/JS：camelCase 变量、PascalCase 类、UPPER_CASE 常量）。 */
function checkNaming(file: ScannedFile, issues: QualityIssue[]): void {
  if (!TSJS_EXT.has(file.extension)) return;
  const sf = ts.createSourceFile(file.relativePath, file.content, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isVariableStatement(node) && !isExported(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          const name = decl.name.text;
          const isConst = (node.declarationList.flags & ts.NodeFlags.Const) !== 0;
          const valid = isConst ? (isCamelCase(name) || isUpperSnake(name)) : isCamelCase(name);
          if (!valid) {
            const expect = isConst ? 'camelCase/UPPER_CASE' : 'camelCase';
            issues.push(issue(file, lineOf(sf, decl.name.getStart(sf)), '命名约定', `变量 '${name}' 命名不符合 ${expect} 约定`));
          }
        }
      }
    }
    if (ts.isClassDeclaration(node) && node.name && ts.isIdentifier(node.name) && !isExported(node)) {
      const name = node.name.text;
      if (!isPascalCase(name)) {
        issues.push(issue(file, lineOf(sf, node.name.getStart(sf)), '命名约定', `类 '${name}' 命名不符合 PascalCase 约定`));
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name && ts.isIdentifier(node.name) && !isExported(node)) {
      const name = node.name.text;
      if (!isCamelCase(name)) {
        issues.push(issue(file, lineOf(sf, node.name.getStart(sf)), '命名约定', `函数 '${name}' 命名不符合 camelCase 约定`));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

/** 代码风格检查入口。 */
export async function checkStyle(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  void config;
  if (!STYLE_EXT.has(file.extension)) return [];
  const lines = file.content.split('\n');
  const issues: QualityIssue[] = [];
  checkIndent(lines, file, issues);
  checkLineLength(lines, file, issues);
  checkTrailingWhitespace(lines, file, issues);
  checkConsecutiveBlank(lines, file, issues);
  checkFinalNewline(file.content, lines, file, issues);
  checkNaming(file, issues);
  return issues;
}