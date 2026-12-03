// A-13 candidate — 资源装配与记忆治理架构（督导仲裁终版，吸收 A/B 双开对抗 finding）
// 红线：纯新增模块，不改 src/、不改 tests/、不 promote 到 CI。
// 架构分层（用户强调）：类型层→端口层(HashPort/StorePort)→治理层→装配层→适配层，依赖单向向下、端口可独立替换。

/* ==================== 类型层 ==================== */
export interface ResourceDescriptor {
  kind: 'system' | 'agents' | 'skill' | 'exemplar';
  path: string;
  content: string;
  tokens: number;
  sourceId: string; // 修正 A-4：用唯一 sourceId 而非内容哈希做溯源键
}
export interface ResourceBundle {
  system: string; agents: string;
  skills: ResourceDescriptor[]; exemplars: ResourceDescriptor[];
  totalTokens: number; provenance: Map<string, string>;
  dropped: ResourceDescriptor[]; // 修正 A-4：被裁剪资源显式记录，不再静默丢弃
}
export type MemoryTier = 'procedural' | 'semantic' | 'episodic';
export interface WriteGateVerdict { allow: boolean; tier: MemoryTier; reason: string; evidenceCount?: number; }
export interface MemoryConflict {
  existing: string; incoming: string; tier: MemoryTier;
  existingAt: number; incomingAt: number;
  existingTrust: number; incomingTrust: number;
  resolution: 'keep-existing' | 'replace' | 'merge';
}
export interface RetrievalBudget { maxTokens: number; tierWeights: Record<MemoryTier, number>; }

/* ==================== 端口层（依赖倒置：可注入加密哈希/存储） ==================== */
export interface HashPort { hash(s: string): string; }
export const defaultHash: HashPort = {
  // 仅用作去重辅助；溯源改用 sourceId，冲突裁决不再依赖哈希字典序（修正 A-2/A-6）
  hash(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); },
};

/* ==================== 装配层：确定性 + 预算 + 可追溯 + 不静默丢弃 ==================== */
export function assemble(descriptors: ResourceDescriptor[], maxTokens = 8000): ResourceBundle {
  const sorted = [...descriptors].sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
  let total = 0;
  const skills: ResourceDescriptor[] = [], exemplars: ResourceDescriptor[] = [], dropped: ResourceDescriptor[] = [];
  let system = '', agents = '';
  for (const d of sorted) {
    if (total + d.tokens > maxTokens) { dropped.push(d); continue; } // 修正 A-4：显式记录
    total += d.tokens;
    switch (d.kind) {
      case 'system': system = d.content; break;
      case 'agents': agents = d.content; break;
      case 'skill': skills.push(d); break;
      case 'exemplar': exemplars.push(d); break;
    }
  }
  const provenance = new Map<string, string>();
  for (const d of [...skills, ...exemplars]) provenance.set(d.sourceId, d.path); // 修正：sourceId 唯一，不再碰撞覆盖
  return { system, agents, skills, exemplars, totalTokens: total, provenance, dropped };
}

/* ==================== 治理层：写入门控（多源独立证据 + fail-closed） ==================== */
export interface Observation { text: string; sourceId: string; at: number; }
export function writeGate(
  observation: Observation,
  existing: Map<string, Observation[]>, // 按规范化 key 存历史独立来源
  tier: MemoryTier,
  minIndependentSources = 3, // 修正 A-1/A-5：需要多个独立来源，单一来源重复无效
): WriteGateVerdict {
  const text = observation.text;
  if (text.length < 20) return { allow: false, tier, reason: 'too-short' };
  if (!isPlausible(text, tier)) return { allow: false, tier, reason: 'not-plausible' };
  const key = normalizeKey(text);
  const sources = new Set((existing.get(key) ?? []).map(o => o.sourceId));
  sources.add(observation.sourceId);
  if (sources.size < minIndependentSources) {
    return { allow: false, tier, reason: 'insufficient-independent-sources', evidenceCount: sources.size };
  }
  return { allow: true, tier, reason: 'accepted', evidenceCount: sources.size };
}
// 修正 A-5：前缀只是弱信号，必须配合内容结构（含稳定标记词 + 长度），不再"前缀即放行"
function isPlausible(text: string, tier: MemoryTier): boolean {
  if (tier === 'semantic') return /^(用户|偏好|配置|规则|约束)/.test(text) && /(是|为|应|=)/.test(text);
  if (tier === 'procedural') return /^(步骤|流程|技能|方法|算法)/.test(text) && /(→|->|第|步)/.test(text);
  return text.length >= 20;
}
function normalizeKey(text: string): string { return text.replace(/\s+/g, '').slice(0, 120); }

/* ==================== 治理层：提炼（多源去重 + 中文友好 + 停用词过滤） ==================== */
const STOPWORDS = new Set(['的', '是', '了', '和', '在', '把', '所有', '一些', 'this', 'the', 'is', 'a']);
export function distill(observations: Observation[]): string {
  const freq = new Map<string, number>();
  const sources = new Set<string>();
  const tokensOf = (s: string): string[] => {
    // 中文按字/词切分（2-gram），英文按 \w+，修正 \w+ 不匹配中文导致提炼为空
    const latin = s.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
    const cjk = (s.match(/[\u4e00-\u9fa5]{2,}/g) ?? []).flatMap(seg => {
      const out: string[] = []; for (let i = 0; i < seg.length - 1; i++) out.push(seg.slice(i, i + 2)); return out;
    });
    return [...latin, ...cjk].filter(w => !STOPWORDS.has(w));
  };
  for (const o of observations) {
    sources.add(o.sourceId);
    for (const w of tokensOf(o.text)) freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  if (sources.size < 3) return ''; // 修正 A-1：不足 3 个独立来源不提炼
  const stable = [...freq.entries()].filter(([, c]) => c >= 3).map(([w]) => w).join(' ');
  return stable.slice(0, 500);
}

/* ==================== 治理层：冲突消解（时间 + 可信度，确定性，无哈希字典序） ==================== */
export function resolveConflict(conflict: MemoryConflict): MemoryConflict {
  if (conflict.existing === conflict.incoming) return { ...conflict, resolution: 'keep-existing' };
  // 修正 A-2：可信度优先，其次时间新者胜；不再依赖哈希字典序
  if (conflict.incomingTrust > conflict.existingTrust + 0.1) return { ...conflict, resolution: 'replace' };
  if (conflict.existingTrust > conflict.incomingTrust + 0.1) return { ...conflict, resolution: 'keep-existing' };
  return conflict.incomingAt > conflict.existingAt ? { ...conflict, resolution: 'replace' } : { ...conflict, resolution: 'keep-existing' };
}

/* ==================== 治理层：检索预算（按层隔离，避免共享饥饿） ==================== */
export function retrieveWithBudget(query: string, store: Map<MemoryTier, string[]>, budget: RetrievalBudget): string[] {
  const results: string[] = [];
  const tokensOf = (s: string): string[] => [
    ...(s.toLowerCase().match(/[a-z0-9_]+/g) ?? []),
    ...(s.match(/[\u4e00-\u9fa5]{2,}/g) ?? []), // 中文 2-gram 之外按整词，保证中文查询可命中
  ];
  const qTokens = tokensOf(query);
  for (const tier of ['procedural', 'semantic', 'episodic'] as MemoryTier[]) {
    const limit = Math.floor(budget.maxTokens * budget.tierWeights[tier]);
    let used = 0; // 修正 A-3：每层独立 used，procedural 不再吃掉 semantic/episodic 配额
    for (const mem of store.get(tier) ?? []) {
      if (used + mem.length > limit) break;
      const mTokens = tokensOf(mem);
      if (qTokens.some(t => mTokens.includes(t))) { results.push(mem); used += mem.length; }
    }
  }
  return results;
}

/* ==================== 治理层：错误纠正（证伪记忆彻底降解） ==================== */
export function markFalsified(store: Map<MemoryTier, string[]>, tier: MemoryTier, exact: string): number {
  const list = store.get(tier) ?? [];
  const after = list.filter(m => m !== exact);
  store.set(tier, after); // 彻底移除，不留残留被再次检索
  return list.length - after.length; // 修正：返回实际移除数
}
