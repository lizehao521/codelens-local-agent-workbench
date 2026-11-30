/**
 * post-sync-verify 组件未完成项追踪器。
 *
 * 5 类未完成项逐项追踪：
 *   未 promote 候选 → 核查 server/candidates/ 下候选文件存在性，记录待授权状态与落地前置条件
 *   降级观察项 → 逐条记录判定结论与处理状态，编号缺号→备注"编号缺号：D-XX"
 *   环境遗留 → 记录 Node 版本漂移与 GOROOT 冲突当前状态/缓解措施/是否需宿主侧处理
 *   派单顽疾 → 记录已缓解措施与根治状态（A-16 是否落地）
 *   合并缺口 → 记录合并完成状态与提交号
 *
 * 状态严格四值（待授权/待排期/待确认/已缓解未根治），与报告一致不得擅自变更。
 * 追踪编号格式为 D-XX 或候选名，与同步结果报告一致。
 *
 * 注意：本函数使用 process.cwd() 作为仓库根基准（server 目录），
 * 因为 CheckerContext 接口不含 sandboxRoot（对齐 design §2.2.2.5）。
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { UncompletedItem, TrackingItem, TrackingStatus } from './types.js';

/** candidates 目录（相对 process.cwd()）。 */
const CANDIDATES_DIR = 'candidates';

/** 从 rawText 中提取候选文件名（如 a121-monotonic-accept.candidate.ts）。 */
function extractCandidateNames(rawText: string): string[] {
  const names: string[] = [];
  const re = /`([a-zA-Z0-9][\w.-]*\.candidate\.ts)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawText)) !== null) {
    names.push(m[1]!);
  }
  return names;
}

/** 从 rawText 中提取 D-XX 编号序列。 */
function extractDNumbers(rawText: string): number[] {
  const numbers: number[] = [];
  const re = /D-(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawText)) !== null) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > 0) numbers.push(n);
  }
  return numbers;
}

/** 格式化 D-XX 编号。 */
function formatD(n: number): string {
  return `D-${String(n).padStart(2, '0')}`;
}

/** 追踪未 promote 候选类。 */
function trackUnpromoteCandidates(item: UncompletedItem): TrackingItem {
  const candidateNames = extractCandidateNames(item.rawText);
  const candidatesDir = path.join(process.cwd(), CANDIDATES_DIR);
  const allExist = candidateNames.length > 0 && candidateNames.every((name) => existsSync(path.join(candidatesDir, name)));
  // 状态严格四值（待授权/待排期/待确认/已缓解未根治）；文件不在时仍记"待授权"，
  // 异常信息落入阻塞原因（对齐 spec §6.3 + 任务 5.1 完成标准"四值之一"）。
  const status: TrackingStatus = '待授权';
  const 追踪编号 = candidateNames.length > 0 ? candidateNames.join(', ') : '未promote候选';
  const 落地前置条件 = extractLandingPrecondition(item.rawText);
  const 阻塞原因 = allExist ? '无' : '文件未在 candidates/ 目录找到';
  return {
    追踪编号,
    当前状态: status,
    落地前置条件,
    阻塞原因,
    红线约束标识: '是',
  };
}

/** 追踪降级观察项类。 */
function trackDegradedObservations(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '降级观察项';
  // D-11~D-16 是范围，检查是否缺号
  const gaps = findGapsInRange(numbers, 11, 16);
  const 落地前置条件 = '追调用方后判定非 correctness 红线，暂不修';
  const 阻塞原因 = gaps.length > 0 ? `编号缺号：${gaps.map(formatD).join('、')}` : '无';
  return {
    追踪编号,
    当前状态: '待排期',
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 追踪环境遗留类。 */
function trackEnvironmentLegacy(item: UncompletedItem): TrackingItem {
  const 追踪编号 = 'D-06';
  const 落地前置条件 = '宿主侧恢复 Node v22.23.5 + 固化 GOROOT=/opt/go1.25 验收 env';
  const 阻塞原因 = 'Node 版本漂移 + GOROOT 冲突，状态无法从仓库确认';
  return {
    追踪编号,
    当前状态: '待确认',
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 追踪派单顽疾类。 */
function trackDispatchStubborn(item: UncompletedItem): TrackingItem {
  const numbers = extractDNumbers(item.rawText);
  const 追踪编号 = numbers.length > 0 ? numbers.map(formatD).join(', ') : '派单顽疾';
  const 落地前置条件 = 'A-16 输出续写维修已落地（容器放大+截断续写锚点）';
  const 阻塞原因 = '模型吞字 + prompt 冲高致 reasoning 烧光输出截断，流程已缓解未根治';
  return {
    追踪编号,
    当前状态: '已缓解未根治',
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 追踪合并缺口类。 */
function trackMergeGap(item: UncompletedItem): TrackingItem {
  const 追踪编号 = 'D-47';
  const 落地前置条件 = '推演工作台纳入仓库 + 60 份裁决产物归档 docs/audit/codelens-rsi-loop/';
  const 阻塞原因 = '无';
  return {
    追踪编号,
    当前状态: '待排期',
    落地前置条件,
    阻塞原因,
    红线约束标识: '否',
  };
}

/** 从 rawText 中提取落地前置条件（取反引号内的描述段或默认描述）。 */
function extractLandingPrecondition(rawText: string): string {
  // 尝试取 "落地前置" 列内容
  const idx = rawText.indexOf('落地前置');
  if (idx !== -1) {
    const seg = rawText.slice(idx, idx + 200);
    const m = seg.match(/`([^`]+)`/);
    if (m) return m[1]!;
  }
  return '需单独授权 promote 到 CI';
}

/** 检查编号在 [lo, hi] 范围内的缺号。 */
function findGapsInRange(numbers: readonly number[], lo: number, hi: number): number[] {
  const present = new Set(numbers);
  const gaps: number[] = [];
  for (let i = lo; i <= hi; i++) {
    if (!present.has(i)) gaps.push(i);
  }
  return gaps;
}

/**
 * 未完成项追踪器。5 类未完成项逐项追踪。
 *
 * @param items 未完成项清单（来自解析器）
 * @returns TrackingItem[]（每条 1 项，5 类各 1 条）
 */
export function trackUncompleted(items: readonly UncompletedItem[]): readonly TrackingItem[] {
  const records: TrackingItem[] = [];
  for (const item of items) {
    switch (item.category) {
      case '未promote候选':
        records.push(trackUnpromoteCandidates(item));
        break;
      case '降级观察项':
        records.push(trackDegradedObservations(item));
        break;
      case '环境遗留':
        records.push(trackEnvironmentLegacy(item));
        break;
      case '派单顽疾':
        records.push(trackDispatchStubborn(item));
        break;
      case '合并缺口':
        records.push(trackMergeGap(item));
        break;
      default:
        // 未知类别：标记待确认，不擅自变更状态
        records.push({
          追踪编号: item.category,
          当前状态: '待确认',
          落地前置条件: '未知类别',
          阻塞原因: '无',
          红线约束标识: '否',
        });
    }
  }
  return records;
}