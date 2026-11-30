/**
 * code-review 组件安全模式维度检查器（代码级）。
 *
 * 形态匹配（正则 + 字符串字面量扫描），检测：
 * - 硬编码密钥/凭证形态（API_KEY=、password=、token=、secret= 赋值字面量）
 * - 注入模式（SQL 拼接、eval()、innerHTML 赋值）
 * - 不安全 API 调用（child_process.exec 非字面量参数）
 * - 路径穿越模式（用户输入直接拼入文件路径）
 * 复用 sensitive-path.isSensitivePath 概念检测硬编码敏感路径字面量。
 * 命中敏感形态 severity = '阻塞'。
 *
 * ⚠️ 此检查器是代码级安全模式检测，与 security-gateway 的工具执行安全闸是不同层次：
 * 前者审代码内容，后者审工具调用。
 */

import { isSensitivePath } from '../../tools/sensitive-path.js';
import type { ScannedFile } from '../file-scanner.js';
import type { ReviewConfig } from '../config.js';
import type { QualityIssue } from '../types.js';

/** 适用安全模式检查的扩展名（全部 9 种文本类型）。 */
const TEXT_EXT = new Set(['.ts', '.tsx', '.css', '.html', '.js', '.mjs', '.cjs', '.json', '.json5']);

/** 安全形态规则。 */
interface SecurityRule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly message: string;
}

/** 安全形态规则表（非全局正则，test 无状态）。 */
const RULES: readonly SecurityRule[] = [
  { name: '硬编码密钥', pattern: /\b(API_KEY|api_key|apiKey)\s*[:=]\s*['"][^'"]{4,}['"]/i, message: '检测到硬编码 API_KEY 凭证字面量' },
  { name: '硬编码凭证', pattern: /\b(password|passwd|pwd|secret|token|private[_-]?key)\s*[:=]\s*['"][^'"]{4,}['"]/i, message: '检测到硬编码密码/密钥/令牌字面量' },
  { name: '代码注入', pattern: /\beval\s*\(/, message: '检测到 eval() 调用，可能引入代码注入' },
  { name: 'HTML 注入', pattern: /\binnerHTML\s*=/, message: '检测到 innerHTML 赋值，可能引入 XSS' },
  { name: 'SQL 注入', pattern: /(['"`])(?:SELECT|INSERT|UPDATE|DELETE)\b.*\1\s*\+/i, message: '检测到 SQL 字符串拼接，可能引入 SQL 注入' },
  { name: '不安全 API', pattern: /\bchild_process\.exec\s*\(/, message: '检测到 child_process.exec 调用，参数需为字面量' },
  { name: '路径穿越', pattern: /path\.join\s*\([^,]+,\s*(req|userInput|input|params|query|body)\b/i, message: '检测到用户输入直接拼入文件路径，可能路径穿越' },
];

/** 字符串字面量正则（匹配引号内内容，供敏感路径扫描）。 */
const STRING_LITERAL_RE = /(['"`])(?:\\.|(?!\1).)*\1/g;

/** 构造 QualityIssue（安全维度，阻塞）。 */
function issue(file: ScannedFile, line: number, rule: string, message: string): QualityIssue {
  return { filePath: file.relativePath, line, dimension: '安全模式', severity: '阻塞', description: `[${rule}] ${message}` };
}

/**
 * 安全模式检查。
 * 逐行匹配安全形态规则表 + 复用 isSensitivePath 扫描硬编码敏感路径字面量。
 */
export async function checkSecurityPattern(file: ScannedFile, config: ReviewConfig): Promise<QualityIssue[]> {
  if (file.skipReason) return [];
  void config;
  if (!TEXT_EXT.has(file.extension)) return [];
  const lines = file.content.split('\n');
  const issues: QualityIssue[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const rule of RULES) {
      if (rule.pattern.test(line)) {
        issues.push(issue(file, i + 1, rule.name, rule.message));
      }
    }
    // 复用 sensitive-path 概念：检测硬编码敏感路径字面量
    for (const m of line.matchAll(STRING_LITERAL_RE)) {
      const literal = m[0]!.slice(1, -1);
      if (isSensitivePath(literal)) {
        issues.push(issue(file, i + 1, '敏感路径', `硬编码敏感路径字面量 '${literal}'`));
      }
    }
  }
  return issues;
}