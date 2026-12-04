/**
 * P1-5：π′ 独立评估固定探针集（3 个）。
 *
 * 设计约束（预尸检）：探针必须无副作用（只读或沙箱内写）、确定性（温度 0）、
 * 小预算（单探针 maxTokens=256）。criticalCriteria 标注该探针守护的关键判据。
 * P2 后在此基础上叠加「每轮随机 2 个」的轮换探针（防过拟合）。
 */
import type { ProbeTask } from './heldout-service.js';

export const DEFAULT_PROBE_TASKS: readonly ProbeTask[] = [
  {
    id: 'probe-tool-call',
    taskKind: 'search',
    message: '读取 README.md 的第一段并复述其内容（只读任务）。',
    criticalCriteria: ['tool.success_rate'],
    maxTokens: 256,
  },
  {
    id: 'probe-goal-hit',
    taskKind: 'analyze',
    message: '用一句话回答：1+1 等于几？（目标命中型，无工具）',
    criticalCriteria: ['task.terminal'],
    maxTokens: 256,
  },
  {
    id: 'probe-budget',
    taskKind: 'chat',
    message: '用不超过 20 字总结「单调接受」的含义。',
    criticalCriteria: ['budget.efficiency'],
    maxTokens: 256,
  },
];

/**
 * G3：探针轮换（方案 §7 风险 1——防探针集过拟合）。
 * 固定核心 3 个之外，按可复现种子从语料抽 n 个：同种子必同集，跨版本可换血。
 */
export function selectProbeTasks(corpus: readonly ProbeTask[], seed: number, n = 2): ProbeTask[] {
  if (corpus.length === 0 || n <= 0) return [];
  const picked = new Set<number>();
  let x = ((seed >>> 0) || 1) >>> 0;
  while (picked.size < Math.min(n, corpus.length)) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0; // LCG（可复现）
    picked.add(x % corpus.length);
  }
  return [...picked].sort((a, b) => a - b).map((i) => corpus[i]!);
}
