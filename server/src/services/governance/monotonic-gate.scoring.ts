/**
 * monotonic-gate 评分纯函数（从 monotonic-gate.ts 拆出；行数棘轮，不改变导出面）。
 */
import type { HeldoutScores } from './monotonic-accept.js';
import type { CriterionVerdict } from '../judge/types.js';

export function verdictsToScores(verdicts: CriterionVerdict[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of verdicts) {
    if (v.status === 'unexec' || v.weightExcluded) continue;
    out[v.criterion] = typeof v.score === 'number' && Number.isFinite(v.score)
      ? Math.max(0, Math.min(1, v.score))
      : v.status === 'pass' ? 1 : 0;
  }
  return out;
}

/** 把历史 verdicts 折算成 base 分数；本次折算成 candidate 分数，键集对齐（缺键补 0）。 */
export function buildHeldout(
  baseVerdicts: CriterionVerdict[],
  candidateVerdicts: CriterionVerdict[],
): HeldoutScores {
  const base = verdictsToScores(baseVerdicts);
  const candidate = verdictsToScores(candidateVerdicts);
  const keys = new Set([...Object.keys(base), ...Object.keys(candidate)]);
  for (const k of keys) {
    if (!(k in base)) base[k] = 0;
    if (!(k in candidate)) candidate[k] = 0;
  }
  return { base, candidate };
}

/** B1：历史判决基线折算——按判据取历次 run 的均分（无读数的判据不出现在结果里）。 */
export function historyScores(
  historyVerdicts: import('../judge/types.js').CriterionVerdict[][],
): Record<string, number> {
  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const run of historyVerdicts) {
    const s = verdictsToScores(run);
    for (const [k, v] of Object.entries(s)) {
      sums[k] = (sums[k] ?? 0) + v;
      counts[k] = (counts[k] ?? 0) + 1;
    }
  }
  const out: Record<string, number> = {};
  for (const k of Object.keys(sums)) out[k] = sums[k]! / counts[k]!;
  return out;
}

/** B1：关键判据相对历史基线的回归名单（本次读数 < 历史均分；无基线/无读数不判回归）。 */
export function detectCriticalRegression(
  runScores: Record<string, number>,
  baseScores: Record<string, number>,
  critical: Set<string>,
  eps = 1e-9,
): string[] {
  const regs: string[] = [];
  for (const c of critical) {
    const b = baseScores[c];
    const r = runScores[c];
    if (b === undefined || r === undefined) continue;
    if (r + eps < b) regs.push(c);
  }
  return regs;
}
