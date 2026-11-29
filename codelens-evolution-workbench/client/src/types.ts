export interface Finding {
  id: string;
  round_id: string;
  side: 'A' | 'B' | '督导';
  severity: string;
  summary: string;
  verdict: string;
  detail: string | null;
}
export interface Probe { id: number; round_id: string; name: string; pass: number; total: number; note: string | null; }
export interface Round {
  id: string; title: string; phase: string; date: string; layer: string; summary: string;
  real_bugs: number; promoted: number; commit_hash: string | null; status: string;
}
export interface Duel {
  id: number; from_side: string; to_side: string; round_id: string;
  finding_count: number; true_count: number; topic: string;
}
export interface ProbeCase {
  id: string; round_id: string; name: string; category: string; status: string; note: string;
}
export interface Decision {
  id: string; round_id: string; problem: string; type: string; disposition: string; status: string;
}
export interface Stage { key: string; label: string; description: string; order_index: number; }
export interface Overview {
  meta: { project: string; version: string; generatedAt: string; totals: Record<string, number> };
  totals: Record<string, number>;
  phaseDistribution: Array<{ phase: string; count: number }>;
  verdictDistribution: Array<{ verdict: string; count: number }>;
  sideDistribution: Array<{ side: string; count: number }>;
  recentRounds: Round[];
}
export interface RoundDetail {
  round: Round;
  findings: Finding[];
  probes: Probe[];
  duels: Duel[];
  probeCases: ProbeCase[];
}
export interface AgentRun {
  id: string; round_id: string; side: string; phase: string; model: string;
  status: string; task_chars: number; tool_calls: number; completion_tokens: number;
  log_path: string | null; note: string | null; created_at: string;
}
export interface PipelineEvent {
  id: number; round_id: string; stage: string; status: string; detail: string; created_at: string;
}
export interface CandidateModule {
  id: string; round_id: string; path: string; status: 'candidate' | 'promoted' | 'landed';
  probes_pass: number; probes_total: number; note: string | null;
}
export interface OpsHealth { ok: boolean; tables: Record<string, number>; }
export interface ParsedVerdict {
  title: string;
  findings: Array<{ id: string; side: string; severity: string; summary: string; verdict: string; kind: string }>;
  probes: Array<{ pass: number; total: number }>;
  commitHashes: string[];
  counts: Record<string, number>;
}
