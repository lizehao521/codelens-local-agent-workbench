/**
 * 调度器终态判定：把 self-upgrade-loop 的 stdout 判成真实结果。
 *
 * 为什么不能只看进程退出码：self-upgrade-loop 在上游预检失败、基线失败、
 * 围栏 FAIL、墙钟用尽时都可能正常退出（exit 0）。旧逻辑把 exit 0 记成 ok=1，
 * scheduler_runs 于是出现 36/36 全绿，而实际大量轮次是 infra / failed。
 *
 * 判定优先级从「最不可接受」到「可接受」：infra > halted > failed > progress > no-pending。
 * 混合输出（同轮既有成功题又有失败题）按失败处理，避免调度面板假绿。
 */

export type LoopOutcomeKind = 'progress' | 'no-pending' | 'failed' | 'halted' | 'infra' | 'unknown';

export interface LoopOutcome {
  ok: boolean;
  kind: LoopOutcomeKind;
  detail: string;
}

const INFRA_PATTERNS: readonly RegExp[] = [
  /FATAL:/,
  /ECONNREFUSED/,
  /LLM 上游预检未通过/,
  /已停机：不派单/,
  /上游不可达/,
];

const HALTED_PATTERNS: readonly RegExp[] = [
  /墙钟预算用尽/,
  /环境问题连续 \d+ 次未修复/,
  /判据层失败，停机等人工修尺子/,
  /资源天花板低于任务规模/,
  /候选模型已轮完/,
  /桥接中止/,
];

const FAILED_PATTERNS: readonly RegExp[] = [
  /✗\s+\S+｜(?:failed|baseline_failed|halted|skipped)\b/,
  /✗ \d+ 次未成立/,
  /⛔ 提议环节失败/,
  /⛔ 提议未落盘/,
];

const PROGRESS_PATTERNS: readonly RegExp[] = [
  /✔\s+\S+｜upgraded\b/,
  /✔ 升级成立/,
  /ADOPTED=([1-9]\d*)/,
];

const NO_PENDING_PATTERNS: readonly RegExp[] = [
  /没有待办题目/,
  /待办 0 题/,
  /题源仍需人工补/,
];

export function judgeLoopOutput(output: string): LoopOutcome {
  const text = String(output ?? '');
  if (!text.trim()) return { ok: false, kind: 'unknown', detail: '空输出' };

  const infra = INFRA_PATTERNS.find((r) => r.test(text));
  if (infra) return { ok: false, kind: 'infra', detail: `命中 ${infra.source}` };

  const halted = HALTED_PATTERNS.find((r) => r.test(text));
  if (halted) return { ok: false, kind: 'halted', detail: `命中 ${halted.source}` };

  const failed = FAILED_PATTERNS.find((r) => r.test(text));
  if (failed) return { ok: false, kind: 'failed', detail: `命中 ${failed.source}` };

  const progress = PROGRESS_PATTERNS.find((r) => r.test(text));
  if (progress) return { ok: true, kind: 'progress', detail: `命中 ${progress.source}` };

  const noPending = NO_PENDING_PATTERNS.find((r) => r.test(text));
  if (noPending) return { ok: true, kind: 'no-pending', detail: `命中 ${noPending.source}` };

  return { ok: false, kind: 'unknown', detail: '未识别到终态标记' };
}