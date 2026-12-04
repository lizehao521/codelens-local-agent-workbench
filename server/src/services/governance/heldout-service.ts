/**
 * π′ 独立评估 · HeldoutService（P1 观测阶段，方案 codelens-pi-heldout-integration-plan.md）。
 *
 * 职责：对「π 基线快照 vs π′」在固定探针集上的执行结果打分，产出与单调门内核
 * 同构的 HeldoutScores，并把评估结论落库。P1 只观测（shadowEvaluate 不拦截）；
 * P2 才把 reject 接到 rollbackTo。
 *
 * undecidable fail-open 细则见 codelens-pi-heldout-p1-tasks.md §A：
 * 评估能力缺失（U1~U6）时保留 π′ + 落 undecidable 行 + 可观测回调，绝不误回滚。
 */
import type { HeldoutScores } from './monotonic-accept.js';

// ===== P1-2：类型与 DDL（DDL 自管，不动 schema.ts——行数尺子 670/670 已满） =====

export interface ProbeTask {
  id: string;
  taskKind: 'search' | 'write' | 'analyze' | 'chat';
  message: string;
  criticalCriteria: string[];
  maxTokens: number;
}

export interface ProbeExecution {
  taskId: string;
  /** 0..1：探针内工具调用成功率（无工具调用记 1）。 */
  toolSuccessRate: number;
  /** 是否收敛收尾（done 且非空正文）。 */
  terminal: boolean;
  /** 0..1：L2 语义完成度；null=评估器不可用（U4 信号）。 */
  semanticScore: number | null;
  tokensUsed: number;
  maxTokens?: number; // 探针预算上界（F-7；缺省按未超支计）
  error?: string;
}

export type HeldoutVerdict = 'accept' | 'reject' | 'undecidable';

export interface HeldoutRunRecord {
  id?: number;
  judgeRunId: number;
  candidateVersion: number;
  baseVersion: number;
  scores: HeldoutScores | null;
  verdict: HeldoutVerdict;
  reason: string;
  createdAt: number;
}

export const HELDOUT_DDL = `
CREATE TABLE IF NOT EXISTS policy_heldout_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judge_run_id INTEGER NOT NULL,
  candidate_version INTEGER NOT NULL,
  base_version INTEGER NOT NULL,
  scores_json TEXT,
  verdict TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_heldout_candidate ON policy_heldout_runs(candidate_version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_heldout_candidate_uq ON policy_heldout_runs(candidate_version); -- F-3：并发双写防护
`;

export interface HeldoutDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T>(sql: string, params?: unknown): T | undefined;
  all<T>(sql: string, params?: unknown): T[];
}

export class HeldoutRepository {
  constructor(private readonly db: HeldoutDb) {
    this.db.exec(HELDOUT_DDL); // 幂等：IF NOT EXISTS
  }

  insert(rec: HeldoutRunRecord): void {
    this.db.run(
      `INSERT INTO policy_heldout_runs
         (judge_run_id, candidate_version, base_version, scores_json, verdict, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [rec.judgeRunId, rec.candidateVersion, rec.baseVersion,
        rec.scores ? JSON.stringify(rec.scores) : null, rec.verdict, rec.reason, rec.createdAt],
    );
  }

  /** P3：按 π 版本取细判记录（观测面用）。 */
  findForVersion(version: number): HeldoutRunRecord | undefined {
    return this.findByCandidate(version);
  }

  findByCandidate(version: number): HeldoutRunRecord | undefined {
    const row = this.db.get<{ judge_run_id: number; candidate_version: number; base_version: number; scores_json: string | null; verdict: HeldoutVerdict; reason: string; created_at: number }>(
      `SELECT * FROM policy_heldout_runs WHERE candidate_version = ? ORDER BY id DESC LIMIT 1`, [version],
    );
    if (!row) return undefined;
    let scores: HeldoutScores | null = null;
    try {
      scores = row.scores_json ? JSON.parse(row.scores_json) as HeldoutScores : null;
    } catch {
      return undefined; // F-9：损坏行不半解析（按无记录处理）
    }
    return {
      judgeRunId: row.judge_run_id, candidateVersion: row.candidate_version, baseVersion: row.base_version,
      scores, verdict: row.verdict, reason: row.reason, createdAt: row.created_at,
    };
  }
}

// ===== P1-3：打分器（纯函数） =====

export const HELDOUT_CRITERIA = ['tool.success_rate', 'task.terminal', 'semantic.completion', 'budget.efficiency'] as const;
function execScores(e: ProbeExecution): Record<string, number> {
  const clamp = (x: number): number => Math.max(0, Math.min(1, x));
  return {
    'tool.success_rate': clamp(e.toolSuccessRate),
    'task.terminal': e.terminal ? 1 : 0,
    // U4：semanticScore 缺失时该判据记 0（键集必须对齐；由调用方判 undecidable）
    'semantic.completion': typeof e.semanticScore === 'number' && Number.isFinite(e.semanticScore) ? clamp(e.semanticScore) : 0,
    'budget.efficiency': e.tokensUsed <= (e.maxTokens ?? Number.POSITIVE_INFINITY) ? 1 : 0, // F-7：probe-budget 关键判据
  };
}

/** 两侧探针结果 → HeldoutScores：逐判据取探针均值，键集对齐、缺键补 0（内核⑤要求）。 */
export function scoreProbeExecutions(
  base: ProbeExecution[],
  candidate: ProbeExecution[],
): HeldoutScores {
  const agg = (runs: ProbeExecution[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const c of HELDOUT_CRITERIA) {
      const vals = runs.map((r) => execScores(r)[c]!);
      out[c] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    }
    return out;
  };
  return { base: agg(base), candidate: agg(candidate) };
}

// ===== P1-4：服务（evaluate = 打分判定；shadowEvaluate = 只记录） =====

export type UndecidableReason =
  | 'HELDOUT_U1_PROBE_ERROR' | 'HELDOUT_U2_BUDGET' | 'HELDOUT_U3_INCOMPLETE'
  | 'HELDOUT_U4_ASSESSOR' | 'HELDOUT_U5_KEYSET' | 'HELDOUT_U6_INFRA';

export interface ProbeExecutor {
  run(task: ProbeTask, policyVersion: number): Promise<ProbeExecution>;
}

export interface HeldoutDeps {
  repo: HeldoutRepository;
  executor: ProbeExecutor;
  /** G3：可为函数（按种子轮换探针，seed=候选版本号）。 */
  tasks: ProbeTask[] | ((seed: number) => ProbeTask[]);
  budgetTokens?: number;
  probeTimeoutMs?: number;
  onDecision?(info: { verdict: HeldoutVerdict; reason: string; candidateVersion: number }): void;
}

export class HeldoutService {
  private consecutiveUndecidable = 0;
  private readonly recent: HeldoutVerdict[] = []; // A.4 滚动窗口（最多 20 次）

  constructor(private readonly deps: HeldoutDeps) {}

  /** P3：观测面查询（按 π 版本取细判记录）。 */
  findForVersion(version: number): HeldoutRunRecord | undefined {
    return this.deps.repo.findByCandidate(version);
  }

  /** P1：评估（含 fail-open）；返回记录，动作由调用方决定（P1 不动作）。 */
  async evaluate(input: {
    judgeRunId: number;
    candidateVersion: number;
    baseVersion: number;
  }): Promise<HeldoutRunRecord> {
    const { judgeRunId, candidateVersion, baseVersion } = input;
    // 幂等（A.5）：同版本已评过 → 原样返回，不重复执行
    const existing = this.deps.repo.findByCandidate(candidateVersion);
    // F-2：undecidable 不短路——评估器恢复后允许重评（accept/reject 才幂等锁死）
    if (existing && existing.verdict !== 'undecidable') return existing;

    let record: HeldoutRunRecord;
    try {
      record = await this.evaluateInner(judgeRunId, candidateVersion, baseVersion);
    } catch (err) {
      record = this.undecidable(judgeRunId, candidateVersion, baseVersion,
        `HELDOUT_U6_INFRA:${err instanceof Error ? err.message.slice(0, 120) : 'unknown'}`);
    }
    try {
      this.deps.repo.insert(record);
    } catch (err) {
      // F-4：落库失败只回调一次（INFRA）；record 仍带真实 verdict，审计缺失由 reason 尾巴暴露
      record.reason += `:PERSIST_FAILED:${err instanceof Error ? err.message.slice(0, 60) : ''}`;
      this.deps.onDecision?.({ verdict: 'undecidable', reason: `HELDOUT_U6_INFRA:persist:${record.reason}`, candidateVersion });
      return record;
    }
    if (record.verdict !== 'undecidable') this.noteResolved(); // A.4：一次有效判定即清零连续计数
    this.recent.push(record.verdict); // G1：窗口率统计（A.4）
    if (this.recent.length > 20) this.recent.shift();
    this.deps.onDecision?.({ verdict: record.verdict, reason: record.reason, candidateVersion });
    return record;
  }

  /** P1 shadow：同 evaluate，语义上「只记录不拦截」由调用方保证（本阶段无回滚路径）。 */
  async shadowEvaluate(input: { judgeRunId: number; candidateVersion: number; baseVersion: number }): Promise<HeldoutRunRecord> {
    return this.evaluate(input);
  }

  private async evaluateInner(judgeRunId: number, candidateVersion: number, baseVersion: number): Promise<HeldoutRunRecord> {
    const tasks = typeof this.deps.tasks === 'function' ? this.deps.tasks(candidateVersion) : this.deps.tasks;
    if (tasks.length === 0) {
      return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U3_INCOMPLETE:no-probes');
    }
    const budget = this.deps.budgetTokens ?? 2000;
    const timeout = this.deps.probeTimeoutMs ?? 30_000;
    const baseRuns: ProbeExecution[] = [];
    const candRuns: ProbeExecution[] = [];
    let spent = 0;
    for (const task of tasks) {
      if (spent > budget) return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U2_BUDGET'); // F-5b 预查
      const pair = await Promise.all([
        this.runProbe(task, baseVersion, timeout),
        this.runProbe(task, candidateVersion, timeout),
      ]);
      const [b, c] = pair;
      if ('error' in b || 'error' in c) {
        return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U1_PROBE_ERROR');
      }
      spent += b.tokensUsed + c.tokensUsed;
      if (spent > budget) return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U2_BUDGET');
      // U4（F-10 收紧）：semanticScore 缺失**或非有限数**（NaN/Inf）→ 评估器不可用，
      // 不得按 0 分计入（否则「评估器坏了」会被误判成「候选差」→ 误回滚）。
      const badScore = (x: number | null): boolean => x === null || typeof x !== 'number' || !Number.isFinite(x);
      if (badScore(b.semanticScore) || badScore(c.semanticScore)) {
        return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U4_ASSESSOR');
      }
      baseRuns.push(b);
      candRuns.push(c);
    }
    if (baseRuns.length !== candRuns.length) {
      return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U3_INCOMPLETE');
    }
    const scores = scoreProbeExecutions(baseRuns, candRuns);
    // U5 断言级保险：键集必须完全对齐且分数有限
    const keys = new Set([...Object.keys(scores.base), ...Object.keys(scores.candidate)]);
    for (const k of keys) {
      const b = scores.base[k]; const c = scores.candidate[k];
      if (typeof b !== 'number' || typeof c !== 'number' || !Number.isFinite(b) || !Number.isFinite(c)) {
        return this.undecidable(judgeRunId, candidateVersion, baseVersion, 'HELDOUT_U5_KEYSET');
      }
    }
    // 判定（F-8 修正）：**只有 critical 回归才 reject**；无回归即 accept——
    // 中性 π′（持平）不得被回滚（P2-3 对 reject 执行回滚，误伤中性候选）。
    // 总分严格提升的内核语义留给真 heldout 影子跑（方案 §3-L3）。
    const critical = new Set(tasks.flatMap((t) => t.criticalCriteria));
    // F-7：critical 判据必须落在打分键集内——静默 ??0 会让关键判据门形同虚设
    const unscored = [...critical].filter((k) => !(k in scores.base) || !(k in scores.candidate));
    if (unscored.length > 0) {
      return this.undecidable(judgeRunId, candidateVersion, baseVersion, `HELDOUT_U5_KEYSET:unscored-critical:${unscored.join(',')}`);
    }
    const regressions = [...critical].filter((k) => (scores.candidate[k] ?? 0) + 1e-9 < (scores.base[k] ?? 0));
    const total = (m: Record<string, number>): number => [...keys].reduce((a, k) => a + (m[k] ?? 0), 0);
    const verdict: HeldoutVerdict = regressions.length > 0 ? 'reject' : 'accept';
    const reason = regressions.length > 0
      ? `CRITICAL_REGRESSION:${regressions.join(',')}`
      : total(scores.candidate) > total(scores.base) ? 'MONOTONIC_IMPROVEMENT' : 'ACCEPT_NO_CRITICAL_REGRESSION';
    return { judgeRunId, candidateVersion, baseVersion, scores, verdict, reason, createdAt: Date.now() };
  }

  private async runProbe(task: ProbeTask, policyVersion: number, timeoutMs: number): Promise<ProbeExecution | { error: string }> {
    try {
      const result = await Promise.race([
        this.deps.executor.run(task, policyVersion),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('probe-timeout')), timeoutMs)),
      ]);
      return result;
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'probe-error' };
    }
  }

  private undecidable(judgeRunId: number, candidateVersion: number, baseVersion: number, reason: string): HeldoutRunRecord {
    this.consecutiveUndecidable += 1;
    if (this.consecutiveUndecidable >= 5) reason += ':degraded'; // A.4 连续 5 次升级
    return { judgeRunId, candidateVersion, baseVersion, scores: null, verdict: 'undecidable', reason, createdAt: Date.now() };
  }

  /** A.4：accept/reject 成功一次即清零连续计数。 */
  noteResolved(): void {
    this.consecutiveUndecidable = 0;
  }

  /** G1（A.4 窗口号）：最近 20 次里 undecidable 率 > 30% 且样本 ≥5 → 细判降级为纯观测。 */
  isDegraded(): boolean {
    const w = this.recent.slice(-20);
    if (w.length < 5) return false;
    return w.filter((v) => v === 'undecidable').length / w.length > 0.3;
  }
}
