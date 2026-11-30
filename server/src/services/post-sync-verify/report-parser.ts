/**
 * post-sync-verify 组件同步结果报告解析器。
 *
 * 按 Markdown 章节结构解析同步结果报告：
 *  - 第二章"已完成清单"提取 5 类已完成项（审计闭环/落地模块/验收基线/推演工作台/决策留痕）
 *  - 第三章"未完成/待办清单"提取 5 类未完成项（未promote候选/降级观察项/环境遗留/派单顽疾/合并缺口）
 *  - 第一章"同步状态核查"提取同步状态核查结论列表
 * 每项保留 category / rawText / sectionRef。
 *
 * pure function 无副作用。
 * 报告缺章节时抛出 AppError('REPORT_PARSE_FAILED', 'REPORT_PARSE_FAILED: ...')。
 */

import { AppError } from '../../utils/errors.js';
import type {
  SyncReport,
  CompletedItem,
  UncompletedItem,
  SyncStatusItem,
  CompletedCategory,
  UncompletedCategory,
} from './types.js';

/** 已完成清单子章节号 → 类别 映射（对齐 spec §5.1 五类）。 */
const COMPLETED_SECTION_MAP: Readonly<Record<string, CompletedCategory>> = {
  '2.1': '审计闭环',
  '2.2': '落地模块',
  '2.3': '验收基线',
  '2.4': '推演工作台',
  '2.5': '决策留痕',
};

/** 未完成清单子章节号 → 类别 映射（对齐 spec §5.2 五类）。 */
const UNCOMPLETED_SECTION_MAP: Readonly<Record<string, UncompletedCategory>> = {
  '3.1': '未promote候选',
  '3.2': '降级观察项',
  '3.3': '环境遗留',
  '3.4': '派单顽疾',
  '3.5': '合并缺口',
};

/** 已完成清单章节标题前缀（## 二、）。 */
const COMPLETED_MAJOR_PREFIX = '二';
/** 未完成清单章节标题前缀（## 三、）。 */
const UNCOMPLETED_MAJOR_PREFIX = '三';
/** 同步状态核查章节标题前缀（## 一、）。 */
const SYNC_STATUS_MAJOR_PREFIX = '一';

/** 主章节标题正则：## + 中文数字 + 、 + 标题。 */
const MAJOR_HEADING_RE = /^##\s+([一二三四五六七八九十]+)、/;
/** 子章节标题正则：### + 数字.数字 + 标题。 */
const SUB_HEADING_RE = /^###\s+(\d+\.\d+)/;

/** 解析报告内容，返回结构化 SyncReport。 */
export function parseReport(content: string, reportPath: string): SyncReport {
  if (typeof content !== 'string' || content.trim() === '') {
    throw new AppError('REPORT_PARSE_FAILED', 'REPORT_PARSE_FAILED: 报告内容为空');
  }

  const lines = content.split('\n');

  // 1. 提取生成时间（头部 `> 生成时间：...`）
  const generatedAt = extractGeneratedAt(lines);

  // 2. 按主章节切分
  const sections = splitMajorSections(lines);

  // 3. 解析同步状态核查（第一章）
  const syncStatus = parseSyncStatusTable(sections.get(SYNC_STATUS_MAJOR_PREFIX) ?? []);

  // 4. 解析已完成清单（第二章）
  const completedItems = parseSubsections<CompletedCategory>(
    sections.get(COMPLETED_MAJOR_PREFIX),
    COMPLETED_SECTION_MAP,
    COMPLETED_MAJOR_PREFIX,
  );

  // 5. 解析未完成清单（第三章）
  const uncompletedItems = parseSubsections<UncompletedCategory>(
    sections.get(UNCOMPLETED_MAJOR_PREFIX),
    UNCOMPLETED_SECTION_MAP,
    UNCOMPLETED_MAJOR_PREFIX,
  );

  // 6. 校验：5 类已完成 + 5 类未完成齐全
  validateSections(completedItems, COMPLETED_SECTION_MAP, '已完成清单');
  validateSections(uncompletedItems, UNCOMPLETED_SECTION_MAP, '未完成清单');

  return {
    reportPath,
    generatedAt,
    syncStatus,
    completedItems,
    uncompletedItems,
  };
}

/** 从头部行提取生成时间。 */
function extractGeneratedAt(lines: readonly string[]): string {
  for (const line of lines) {
    const m = line.match(/生成时间[：:]\s*([^\n>]+)/);
    if (m) return (m[1] ?? '').trim();
  }
  return '';
}

/**
 * 按主章节（## 标题）切分行列表。
 * 返回 Map<中文数字, 该主章节内的行（不含 ## 标题行）>。
 */
function splitMajorSections(lines: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  let buf: string[] = [];
  for (const line of lines) {
    const m = line.match(MAJOR_HEADING_RE);
    if (m) {
      // 刷新上一个章节
      if (current !== null) {
        sections.set(current, buf);
      }
      current = m[1] ?? null;
      buf = [];
      continue;
    }
    if (current !== null) {
      buf.push(line);
    }
  }
  // 刷新最后一个章节
  if (current !== null) {
    sections.set(current, buf);
  }
  return sections;
}

/**
 * 在主章节行内按子章节（### 标题）切分并解析为条目。
 * 泛型 C 为类别联合类型（CompletedCategory 或 UncompletedCategory）。
 * @param lines 主章节内的行（不含 ## 标题行）
 * @param sectionMap 子章节号 → 类别 映射
 * @param majorName 主章节名（用于错误信息）
 */
function parseSubsections<C extends string>(
  lines: readonly string[] | undefined,
  sectionMap: Readonly<Record<string, C>>,
  majorName: string,
): Array<{ readonly category: C; readonly rawText: string; readonly sectionRef: string }> {
  if (!lines || lines.length === 0) {
    throw new AppError(
      'REPORT_PARSE_FAILED',
      `REPORT_PARSE_FAILED: 缺少 ${majorName}章节`,
    );
  }

  // 收集子章节边界
  const boundaries: Array<{ num: string; start: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(SUB_HEADING_RE);
    if (m) {
      const num = m[1] ?? '';
      if (sectionMap[num] !== undefined) {
        boundaries.push({ num, start: i });
      }
    }
  }

  if (boundaries.length === 0) {
    throw new AppError(
      'REPORT_PARSE_FAILED',
      `REPORT_PARSE_FAILED: ${majorName}内未找到任何子章节（### 数字.数字）`,
    );
  }

  const items: Array<{ readonly category: C; readonly rawText: string; readonly sectionRef: string }> = [];
  for (let b = 0; b < boundaries.length; b++) {
    const { num, start } = boundaries[b]!;
    const end = b + 1 < boundaries.length ? boundaries[b + 1]!.start : lines.length;
    const rawLines = lines.slice(start, end);
    // rawText = 子章节内容（含 ### 标题行），去除首尾空行
    const rawText = rawLines.join('\n').replace(/^\n+|\n+$/g, '');
    const category = sectionMap[num]!;
    items.push({ category, rawText, sectionRef: num });
  }

  return items;
}

/** 校验 5 类子章节齐全。 */
function validateSections(
  items: readonly { readonly sectionRef: string }[],
  sectionMap: Readonly<Record<string, string>>,
  majorName: string,
): void {
  const expected = new Set(Object.keys(sectionMap));
  const seen = new Set(items.map((i) => i.sectionRef));
  for (const num of expected) {
    if (!seen.has(num)) {
      throw new AppError(
        'REPORT_PARSE_FAILED',
        `REPORT_PARSE_FAILED: ${majorName}缺少章节 ${num}`,
      );
    }
  }
}

/** 解析同步状态核查表格（| 核查项 | 结论 |）。 */
function parseSyncStatusTable(lines: readonly string[] | undefined): SyncStatusItem[] {
  if (!lines || lines.length === 0) return [];
  const result: SyncStatusItem[] = [];
  let headerSeen = false;
  for (const line of lines) {
    if (!line.startsWith('|')) continue;
    // 跳过分隔行 |---|---|
    if (/^\|[\s\-:|]+\|$/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    // 跳过表头行
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }
    result.push({ item: cells[0] ?? '', conclusion: cells[1] ?? '' });
  }
  return result;
}