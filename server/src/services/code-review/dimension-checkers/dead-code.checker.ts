/**
 * code-review 组件死代码维度检查器。
 *
 * AST 分析（TypeScript compiler API），检测：
 * - 未使用导入（import 未在文件中引用）
 * - 未使用变量（declared but never referenced，排除 export）
 * - 未使用函数（declared but never called within file，排除 export）
 * - 不可达分支（return 后语句、条件恒假分支）
 * severity = '建议'。非 TS/JS 文件返回空数组（标注"通过"）。
 */

import ts from 'typescript';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** TS/JS 系扩展名。 */
const TSJS_EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs']);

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

/** 构造 QualityIssue（死代码维度，建议）。 */
function issue(file: ScannedFile, line: number, rule: string, message: string): QualityIssue {
  return { filePath: file.relativePath, line, dimension: '死代码', severity: '建议', description: `[${rule}] ${message}` };
}

/** 标识符节点是否为声明名（而非引用）。 */
function isDeclarationIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isImportSpecifier(parent)) return parent.name === node || parent.propertyName === node;
  if (ts.isImportClause(parent)) return parent.name === node;
  if (ts.isNamespaceImport(parent)) return parent.name === node;
  if (ts.isVariableDeclaration(parent)) return parent.name === node;
  if (ts.isFunctionDeclaration(parent) || ts.isClassDeclaration(parent)) return parent.name === node;
  if (ts.isBindingElement(parent)) return parent.name === node || parent.propertyName === node;
  if (ts.isPropertyDeclaration(parent)) return parent.name === node;
  if (ts.isMethodDeclaration(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent)) return parent.name === node;
  if (ts.isEnumDeclaration(parent)) return parent.name === node;
  if (ts.isParameter(parent)) return parent.name === node;
  if (ts.isLabeledStatement(parent)) return parent.label === node;
  if (ts.isTypeParameterDeclaration(parent)) return parent.name === node;
  return false;
}

/** 收集文件中所有被引用的标识符名（排除声明名位置）。 */
function collectReferences(sf: ts.SourceFile): Set<string> {
  const refs = new Set<string>();
  function visit(node: ts.Node) {
    if (ts.isIdentifier(node) && !isDeclarationIdentifier(node)) refs.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return refs;
}

/** 声明节点是否有 export 修饰符。 */
function isExported(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (!modifiers) return false;
  return modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

/** 检测未使用导入。 */
function checkImports(sf: ts.SourceFile, refs: Set<string>, file: ScannedFile, issues: QualityIssue[]): void {
  for (const node of sf.statements) {
    if (!ts.isImportDeclaration(node)) continue;
    const clause = node.importClause;
    if (!clause) continue;
    if (clause.name && !refs.has(clause.name.text)) {
      issues.push(issue(file, lineOf(sf, clause.name.getStart(sf)), '未使用导入', `默认导入 '${clause.name.text}' 未在文件中引用`));
    }
    if (clause.namedBindings) {
      if (ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          if (!refs.has(el.name.text)) {
            issues.push(issue(file, lineOf(sf, el.name.getStart(sf)), '未使用导入', `导入 '${el.name.text}' 未在文件中引用`));
          }
        }
      } else if (ts.isNamespaceImport(clause.namedBindings)) {
        const name = clause.namedBindings.name.text;
        if (!refs.has(name)) {
          issues.push(issue(file, lineOf(sf, clause.namedBindings.name.getStart(sf)), '未使用导入', `命名空间导入 '${name}' 未在文件中引用`));
        }
      }
    }
  }
}

/** 检测未使用变量与未使用函数。 */
function checkDeclarations(sf: ts.SourceFile, refs: Set<string>, file: ScannedFile, issues: QualityIssue[]): void {
  for (const node of sf.statements) {
    if (ts.isVariableStatement(node) && !isExported(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && !refs.has(decl.name.text)) {
          issues.push(issue(file, lineOf(sf, decl.name.getStart(sf)), '未使用变量', `变量 '${decl.name.text}' 声明后未在文件中引用`));
        }
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name && ts.isIdentifier(node.name) && !isExported(node)) {
      if (!refs.has(node.name.text)) {
        issues.push(issue(file, lineOf(sf, node.name.getStart(sf)), '未使用函数', `函数 '${node.name.text}' 声明后未在文件中调用`));
      }
    }
  }
}

/** 字面量是否为恒假条件（false / 0）。 */
function isLiteralFalse(expr: ts.Expression): boolean {
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (ts.isNumericLiteral(expr) && expr.text === '0') return true;
  return false;
}

/** 检测不可达分支（return 后语句、条件恒假分支）。 */
function checkUnreachable(sf: ts.SourceFile, file: ScannedFile, issues: QualityIssue[]): void {
  function visit(node: ts.Node) {
    if (ts.isBlock(node)) {
      let seenReturn = false;
      for (const stmt of node.statements) {
        if (seenReturn) {
          issues.push(issue(file, lineOf(sf, stmt.getStart(sf)), '不可达分支', 'return 后的语句不可达'));
        }
        if (ts.isReturnStatement(stmt)) seenReturn = true;
      }
      for (const stmt of node.statements) {
        if (ts.isIfStatement(stmt) && isLiteralFalse(stmt.expression)) {
          const then = stmt.thenStatement;
          issues.push(issue(file, lineOf(sf, then.getStart(sf)), '不可达分支', '条件恒假的分支不可达'));
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

/** 死代码检查入口。 */
export async function checkDeadCode(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  void config;
  if (!TSJS_EXT.has(file.extension)) return [];
  const sf = ts.createSourceFile(file.relativePath, file.content, ts.ScriptTarget.Latest, true, scriptKind(file.extension));
  const refs = collectReferences(sf);
  const issues: QualityIssue[] = [];
  checkImports(sf, refs, file, issues);
  checkDeclarations(sf, refs, file, issues);
  checkUnreachable(sf, file, issues);
  return issues;
}