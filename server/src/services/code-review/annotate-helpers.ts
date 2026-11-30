/**
 * code-review 组件注释语义校验辅助函数。
 *
 * 供 AdversaryService.adversarialAnnotate 与 AnnotateService.annotate 复用，
 * 避免重复实现语义零改变校验 / 不可推断行计算 / diff 生成。
 *
 * - verifySemanticZeroChange：注释后代码行（非注释）与原代码行逐行比对，
 *   原代码行内容与顺序必须完全一致，仅新增注释行；不一致则拒绝（DFX §4.2.2）。
 * - computeUninferrable：原代码行中无注释行前置的 → LOGIC_UNINFERRABLE。
 * - buildAnnotationDiff：复用 text-diff 的 lineDiff/renderUnified 生成 unified diff。
 */
import { lineDiff, renderUnified } from '../../tools/builtin/text-diff.tool.js';

/** 提取注释后内容中的代码行（排除注释行）。 */
function extractCodeLines(content: string, ext: string): string[] {
  const lines = content.split('\n');
  const code: string[] = [];
  let inBlock = false;
  const isHtml = ext === '.html';
  for (const line of lines) {
    const t = line.trimStart();
    if (inBlock) {
      if (t.includes('*/') || (isHtml && t.includes('-->'))) inBlock = false;
      continue;
    }
    if (isHtml) {
      if (t.startsWith('<!--')) {
        if (!t.includes('-->')) inBlock = true;
        continue;
      }
    } else {
      if (t.startsWith('//')) continue;
      if (t.startsWith('/*')) {
        if (!t.includes('*/')) inBlock = true;
        continue;
      }
    }
    code.push(line);
  }
  return code;
}

/**
 * 语义零改变校验：注释后代码行（非注释）与原代码行逐行比对。
 * 原代码行内容与顺序必须完全一致，仅新增注释行；不一致则拒绝。
 */
export function verifySemanticZeroChange(original: string, annotated: string, ext: string): boolean {
  const origLines = original.split('\n');
  const codeLines = extractCodeLines(annotated, ext);
  if (codeLines.length !== origLines.length) return false;
  for (let i = 0; i < origLines.length; i += 1) {
    if (codeLines[i] !== origLines[i]) return false;
  }
  return true;
}

/** 计算不可推断行号：原代码行中无注释行前置的。 */
export function computeUninferrable(original: string, annotated: string, ext: string): number[] {
  const origLines = original.split('\n');
  const annLines = annotated.split('\n');
  const hasComment: boolean[] = new Array<boolean>(origLines.length).fill(false);
  let origIdx = 0;
  let prevComment = false;
  const isHtml = ext === '.html';
  for (const line of annLines) {
    const t = line.trimStart();
    const isComment = isHtml ? t.startsWith('<!--') : t.startsWith('//') || t.startsWith('/*');
    if (isComment) {
      prevComment = true;
      continue;
    }
    if (origIdx < origLines.length && line === origLines[origIdx]!) {
      if (prevComment) hasComment[origIdx] = true;
      origIdx += 1;
    }
    prevComment = false;
  }
  const out: number[] = [];
  for (let i = 0; i < origLines.length; i += 1) {
    if (!hasComment[i]) out.push(i + 1);
  }
  return out;
}

/** 生成注释 diff（unified 格式），复用 text-diff 的 lineDiff/renderUnified。 */
export function buildAnnotationDiff(original: string, annotated: string): string {
  return renderUnified(lineDiff(original.split('\n'), annotated.split('\n')), 3).text;
}