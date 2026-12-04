/**
 * A-13 编排/资源记忆架构 —— 真实调用点装配层（接线任务，D-52）。
 *
 * orchestration.ts / resource-memory.ts 的两个纯函数模块此前是「孤岛模块」（D-50）。
 * 本文件提供薄装配层，把它们接到真实链路：
 *  1. 编排层：assertDAG —— task-decomposer 展开 DAG 时用它做「环检测 + 重复边去重」
 *     的统一校验；纯函数，无环时原样返回拓扑序。
 *  2. 资源层：assembleResources —— 把已知资源描述符装配成带预算/溯源/显式裁剪的 bundle，
 *     供 system prompt 装配可选使用（无描述符时返回空 bundle，向后兼容）。
 *
 * 设计（与 A-14/A-15 同构）：全部可选、无副作用、无 ctx 时零影响；
 * 依赖单向向下：本装配层 → 纯函数内核，不反向依赖调用方。
 */
import {
  topoSortDAG, defaultGovernance,
  type GovernancePort,
} from './orchestration.js';
import {
  assemble, retrieveWithBudget,
  type ResourceDescriptor, type ResourceBundle, type MemoryTier, type RetrievalBudget,
} from './resource-memory.js';

/** 编排层：校验依赖 DAG 并给出拓扑序。重复边去重、有环抛错（沿用内核 fail-closed）。 */
export function assertDAG(nodes: string[], edges: [string, string][]): string[] {
  return topoSortDAG(nodes, edges);
}

/** 暴露默认治理端口给装配层（fork 权限收窄 / 沙箱收窄策略），不修改内核。 */
export function governancePort(): GovernancePort {
  return defaultGovernance;
}

/** 资源层：装配资源描述符，带 token 预算、sourceId 溯源与显式 dropped 记录。 */
export function assembleResources(descriptors: ResourceDescriptor[], maxTokens = 8000): ResourceBundle {
  return assemble(descriptors, maxTokens);
}

/** 记忆层：按层隔离预算检索，避免 procedural 吃掉 semantic/episodic 配额。 */
export function retrieveMemory(
  query: string,
  store: Map<MemoryTier, string[]>,
  budget: RetrievalBudget,
): string[] {
  return retrieveWithBudget(query, store, budget);
}

/** B2：技能定义 → 资源描述符（token 按 4 字符/粗估，sourceId=技能名）。 */
export function skillResourceDescriptors(
  skills: Array<{ name: string; description?: string; steps?: string[] }>,
): ResourceDescriptor[] {
  return skills.map((s) => {
    const steps = (s.steps ?? []).map((x, i) => `${i + 1}. ${x}`).join('\n');
    const content = `${s.name} — ${s.description ?? ''}${steps ? `\n步骤：\n${steps}` : ''}`;
    return {
      kind: 'skill' as const,
      path: `skill:${s.name}`,
      content,
      tokens: Math.max(1, Math.ceil(content.length / 4)),
      sourceId: s.name,
    };
  });
}
