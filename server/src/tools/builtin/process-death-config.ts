/**
 * 进程死亡判决的可配置项（治理方案落地）。
 *
 * 三个旋钮都可通过环境变量覆盖，默认值为已验证的稳定值：
 *   - RSI_KILLPT_DEATH_WAIT_MS    有界等待上限（默认 1000ms）
 *   - RSI_KILLPT_POLL_STEP_MS     轮询步长（默认 10ms）
 *   - RSI_KILLPT_PID_REUSE_GUARD  是否启用 PID 复用校验（默认 true）
 *
 * 约束：等待上限与步长做合法区间钳制，避免误配导致测试卡死或抖动。
 */

export interface ProcessDeathConfig {
  /** 等待目标进入终止态的上限（ms）。 */
  readonly deathWaitMs: number;
  /** 轮询步长（ms）。 */
  readonly pollStepMs: number;
  /** 是否启用 starttime PID 复用校验。 */
  readonly pidReuseGuard: boolean;
}

const DEFAULTS: ProcessDeathConfig = {
  deathWaitMs: 1000,
  pollStepMs: 10,
  pidReuseGuard: true,
};

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** 读取当前配置（每次调用读 env，便于测试内动态调整）。 */
export function getProcessDeathConfig(): ProcessDeathConfig {
  return {
    deathWaitMs: clampInt(process.env.RSI_KILLPT_DEATH_WAIT_MS, DEFAULTS.deathWaitMs, 50, 30_000),
    pollStepMs: clampInt(process.env.RSI_KILLPT_POLL_STEP_MS, DEFAULTS.pollStepMs, 1, 200),
    pidReuseGuard: process.env.RSI_KILLPT_PID_REUSE_GUARD !== 'false',
  };
}

export const PROCESS_DEATH_CONFIG_DEFAULTS = DEFAULTS;
