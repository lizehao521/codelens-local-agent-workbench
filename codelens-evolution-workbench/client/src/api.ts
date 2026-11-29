import type { Overview, Round, RoundDetail, Duel, ProbeCase, Decision, Stage, AgentRun, PipelineEvent, CandidateModule, OpsHealth, ParsedVerdict } from './types';

const BASE = '';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`API ${path} -> ${res.status}`);
  return res.json() as Promise<T>;
}
async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  const data = await res.json() as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `API ${path} -> ${res.status}`);
  return data;
}

export const api = {
  overview: () => get<Overview>('/api/overview'),
  rounds: () => get<Round[]>('/api/rounds'),
  round: (id: string) => get<RoundDetail>(`/api/rounds/${encodeURIComponent(id)}`),
  duels: () => get<Duel[]>('/api/duels'),
  probeCases: () => get<ProbeCase[]>('/api/probe-cases'),
  stages: () => get<Stage[]>('/api/stages'),
  decisions: () => get<Decision[]>('/api/decisions'),
  // L2 可操作 API
  opsHealth: () => get<OpsHealth>('/api/ops/health'),
  agentRuns: () => get<AgentRun[]>('/api/ops/agent-runs'),
  pipelineEvents: (round?: string) => get<PipelineEvent[]>(`/api/ops/pipeline-events${round ? `?round=${encodeURIComponent(round)}` : ''}`),
  candidates: () => get<CandidateModule[]>('/api/ops/candidates'),
  parseVerdict: (file: string) => post<ParsedVerdict>('/api/ops/parse-verdict', { file }),
  importVerdict: (file: string) => post<{ ok: boolean; roundId: string; imported: number }>('/api/ops/import-verdict', { file }),
  buildTaskBook: (opts: { round: string; topic: string; targetModule: string; sourceCode: string; role: 'A' | 'B' }) =>
    post<{ ok: boolean; taskBook: string; chars: number }>('/api/ops/build-taskbook', opts),
  dispatchPreview: (opts: { port: number; side: 'A' | 'B'; taskFile: string }) =>
    post<{ ok: boolean; command: string; note: string }>('/api/ops/dispatch-preview', opts),
  setCandidateStatus: (id: string, status: string) => post<{ ok: boolean }>(`/api/ops/candidates/${encodeURIComponent(id)}/status`, { status }),
};
