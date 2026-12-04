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
