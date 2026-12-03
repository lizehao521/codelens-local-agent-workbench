/**
 * Agent loop 的纯函数辅助（从 agent-loop.service.ts 抽出）。
 *
 * 抽出原因：主文件触达行数棘轮上限，而这些函数无 IO、无状态、可独立单测。
 * 主文件保留 re-export，既有 import 路径不变。
 */

export interface TrialLock {
  provider: string;
  model: string;
  baseUrl?: string;
}

/**
 * 本轮真正使用的上游三元组。
 *
 * 三条规则（顺序即优先级）：
 * 1. 自带 BYOK Key 的请求永不被锁 —— 用户自己选的上游优先级最高；
 * 2. 无 Key 且服务端配了兜底 Key（fallback）+ 锁定项存在 → 强制覆盖 provider/model；
 * 3. 锁定项没配 baseUrl 时保留请求里的 customBaseUrl（不误伤自带端点 + 自带 Key 的场景）。
 */
export function resolveTrialTarget<
  T extends { provider: string; model: string; customBaseUrl?: string },
>(
  req: T,
  isFallback: boolean,
  lock: TrialLock | null | undefined,
): { provider: string; model: string; customBaseUrl: string | undefined } {
  if (!isFallback || !lock) {
    return { provider: req.provider, model: req.model, customBaseUrl: req.customBaseUrl };
  }
  return {
    provider: lock.provider,
    model: lock.model,
    // 兜底用的是服务端 Key，因此 Base URL 必须完全由服务端锁定项决定：
    // 绝不把请求里用户自带的 customBaseUrl 与服务端 Key 组合使用，否则等于把 Key 发往任意地址。
    customBaseUrl: lock.baseUrl,
  };
}

/**
 * 从本轮工具调用里挑出「本轮将被改动的文件」路径，作为快照白名单。
 * 只认 `fs.write`；rename 要同时算 `path` 与 `newPath`。
 */
export function selectFilesToSnapshot(
  items: Array<{ toolCall: { tool_name: string }; args: Record<string, unknown> }>,
): string[] {
  const paths = new Set<string>();
  for (const item of items) {
    if (item.toolCall.tool_name !== 'fs.write') continue;
    if (typeof item.args?.operation !== 'string') continue;
    for (const key of ['path', 'newPath'] as const) {
      const value = item.args?.[key];
      if (typeof value === 'string' && value.trim().length > 0) paths.add(value.trim());
    }
  }
  return [...paths];
}

/**
 * 本轮「新建文件」候选：`fs.write` 且 `operation=create` 的 path。
 * overwrite/append 对缺失路径也会新建文件，须一并进白名单。
 */
export function selectCreatedFiles(
  items: Array<{ toolCall: { tool_name: string }; args: Record<string, unknown> }>,
): string[] {
  const paths = new Set<string>();
  for (const item of items) {
    if (item.toolCall.tool_name !== 'fs.write') continue;
    if (!['create', 'overwrite', 'append'].includes(item.args?.operation as string)) continue;
    const value = item.args?.path;
    if (typeof value === 'string' && value.trim().length > 0) paths.add(value.trim());
  }
  return [...paths];
}
