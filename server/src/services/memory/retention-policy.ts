/**
 * C1 声明：Memory 维——长期记忆的保留预算与冲突消解策略。
 *
 * 目标：给「哪些记忆能留在上下文 / 新记忆与旧记忆冲突时怎么选」一套可判定的
 * 纯函数，避免把长期记忆变成只增不减的日志。所有决策 fail-closed：
 * 预算不明、信任不足、冲突无法判定时倾向保留旧记忆或直接淘汰新记忆。
 */

export type MemoryTier = 'procedural' | 'semantic' | 'episodic';

export interface MemoryRecord {
  id: string;
  tier: MemoryTier;
  content: string;
  tokens: number;
  createdAt: number;
  trust: number;
  pinned?: boolean;
}

export interface RetentionBudget {
  maxTokens: number;
  minTrust: number;
  maxPerTier?: Partial<Record<MemoryTier, number>>;
}

export interface RetentionPlan {
  kept: MemoryRecord[];
  evicted: MemoryRecord[];
  keptTokens: number;
  evictedTokens: number;
}

export type ConflictResolution = 'keep-existing' | 'replace' | 'merge';

export interface ConflictDecision {
  resolution: ConflictResolution;
  reason: string;
  winner?: MemoryRecord;
}

const TIER_WEIGHT: Record<MemoryTier, number> = {
  procedural: 0,
  semantic: 1,
  episodic: 2,
};

function normalizedTrust(record: MemoryRecord): number {
  return Number.isFinite(record.trust) ? Math.max(0, Math.min(1, record.trust)) : 0;
}

/**
 * 保留计划：pin > 层权重 > 信任 > 时间。预算为正且有限才裁剪；
 * 预算非法（NaN/<=0）时 fail-closed：只保留 pinned，其余全部淘汰。
 */
export function selectRetained(records: readonly MemoryRecord[], budget: RetentionBudget): RetentionPlan {
  const maxTokens = Number.isFinite(budget.maxTokens) && budget.maxTokens > 0 ? budget.maxTokens : 0;
  const minTrust = Number.isFinite(budget.minTrust) ? Math.max(0, Math.min(1, budget.minTrust)) : 1;
  const perTier = budget.maxPerTier ?? {};

  const eligible = records.filter((r) => normalizedTrust(r) >= minTrust && r.tokens >= 0);
  const sorted = [...eligible].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const tw = TIER_WEIGHT[a.tier] - TIER_WEIGHT[b.tier];
    if (tw !== 0) return tw;
    const trust = normalizedTrust(b) - normalizedTrust(a);
    if (trust !== 0) return trust;
    return b.createdAt - a.createdAt;
  });

  const kept: MemoryRecord[] = [];
  const evicted: MemoryRecord[] = [];
  let keptTokens = 0;
  let evictedTokens = 0;
  const tierCounts: Record<MemoryTier, number> = { procedural: 0, semantic: 0, episodic: 0 };

  for (const record of sorted) {
    const limit = perTier[record.tier];
    const overTier = limit !== undefined && tierCounts[record.tier] >= limit;
    // 非法/零预算 fail-closed：只保留 pinned；其余显式淘汰。
    if (maxTokens === 0 && !record.pinned) {
      evicted.push(record);
      evictedTokens += record.tokens;
      continue;
    }
    const overBudget = maxTokens > 0 && keptTokens + record.tokens > maxTokens;
    if (overTier || overBudget) {
      evicted.push(record);
      evictedTokens += record.tokens;
      continue;
    }
    kept.push(record);
    keptTokens += record.tokens;
    tierCounts[record.tier] += 1;
  }

  // 被 minTrust 挡住的记录也必须显式进 evicted，不做静默丢弃。
  for (const record of records) {
    if (!eligible.includes(record)) {
      evicted.push(record);
      evictedTokens += record.tokens;
    }
  }

  return { kept, evicted, keptTokens, evictedTokens };
}

/**
 * 冲突消解：
 *  - 内容完全相同 → keep-existing（低代价去重）；
 *  - 新记忆信任显著更高（>0.15）→ replace；
 *  - 同层且信任接近 → merge（保留双方内容，取更高信任与更新时间）；
 *  - 其余 → keep-existing（fail-closed，不让未经证实的记忆覆盖旧记忆）。
 */
export function resolveConflict(existing: MemoryRecord, incoming: MemoryRecord): ConflictDecision {
  if (existing.content.trim() === incoming.content.trim()) {
    return { resolution: 'keep-existing', reason: '内容相同，去重' };
  }
  const oldTrust = normalizedTrust(existing);
  const newTrust = normalizedTrust(incoming);
  if (newTrust > oldTrust + 0.15) {
    return { resolution: 'replace', reason: '新记忆信任显著更高', winner: incoming };
  }
  if (existing.tier === incoming.tier && Math.abs(newTrust - oldTrust) <= 0.15) {
    const merged: MemoryRecord = {
      ...existing,
      content: `${existing.content}\n${incoming.content}`,
      tokens: existing.tokens + incoming.tokens,
      createdAt: Math.max(existing.createdAt, incoming.createdAt),
      trust: Math.max(oldTrust, newTrust),
      pinned: existing.pinned || incoming.pinned,
    };
    return { resolution: 'merge', reason: '同层且信任接近，保留双方内容', winner: merged };
  }
  return { resolution: 'keep-existing', reason: '新记忆未显著优于旧记忆，fail-closed' };
}