/**
 * code-review 组件圈复杂度维度检查器。
 *
 * AST 控制流分析（TypeScript compiler API），分支点计数：
 * if/else、for、while、case、&&、||、?: 每个 +1。
 * 函数级圈复杂度 = 1 + 分支点数；超阈值（默认 10）报告，关联函数名与行号。
 * severity = '重要'。非 TS/JS 文件返回空数组（标注"通过"）。
 */

import ts from 'typescript';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** TS/JS 系扩展名。 */
const TSJS_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

/** 圈复杂度默认阈值。 */
const DEFAULT_THRESHOLD = 10;

/** 扩展名 → ScriptKind。 */
function scriptKind(ext: string): ts.ScriptKind {
  switch (ext) {
    case '.tsx': return ts.ScriptKind.TSX;
    case '.mts': case '.cts': case '.ts': return ts.ScriptKind.TS;
    case '.js': case '.mjs': case '.cjs': return ts.ScriptKind.JS;
    default: return ts.ScriptKind.Unknown;
  }
}

/** 0-based offset → 1-based 行号。 */
function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

/** 节点是否为函数-like（需独立计算复杂度）。 */
function isFunctionLike(node: ts.Node): node is ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | ts.ConstructorDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration {
  return ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node)
    || ts.isConstructorDeclaration(node)
    || ts.isGetAccessorDeclaration(node)
    || ts.isSetAccessorDeclaration(node);
}

/** 函数名（匿名 → '<anonymous>'）。 */
function functionName(node: ts.Node): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
    return node.name.text;
  }
  return '<anonymous>';
}

/** 统计函数体分支点数（排除嵌套函数体）。 */
function countBranches(body: ts.Node): number {
  let count = 0;
  function visit(node: ts.Node) {
    if (isFunctionLike(node) && node !== body) return;
    if (ts.isIfStatement(node)) count += 1;
    else if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) count += 1;
    else if (ts.isWhileStatement(node) || ts.isDoStatement(node)) count += 1;
    else if (ts.isCaseClause(node)) count += 1;
    else if (ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken)) count += 1;
    else if (ts.isConditionalExpression(node)) count += 1;
    ts.forEachChild(node, visit);
  }
  visit(body);
  return count;
}

/**
 * 圈复杂度检查。
 * 遍历函数-like节点，统计分支点数，超阈值报告函数名与复杂度值。
 */
export async function checkComplexity(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  void config;
  if (!TSJS_EXT.has(file.extension)) return [];
  const sf = ts.createSourceFile(file.relativePath, file.content, ts.ScriptTarget.Latest, true, scriptKind(file.extension));
  const issues: QualityIssue[] = [];
  function visit(node: ts.Node) {
    if (isFunctionLike(node)) {
      const body = node.body;
      if (body) {
        const complexity = 1 + countBranches(body);
        if (complexity > DEFAULT_THRESHOLD) {
          issues.push({
            filePath: file.relativePath,
            line: lineOf(sf, node.getStart(sf)),
            dimension: '圈复杂度',
            severity: '重要',
            description: `函数 '${functionName(node)}' 圈复杂度 ${complexity} 超过阈值 ${DEFAULT_THRESHOLD}`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return issues;
}