/**
 * scheduler_config DB 持久化 + env→DB 迁移（D3）。
 *
 * 调度器配置从 env 迁移到 DB 持久化，重启后从 DB 读回。
 * 调度器服务（D4，src/services/rsi/scheduler.service.ts）不改：
 *   - 配置通过现有 start(config?) 接口传入
 *   - intervalMs 通过 process.env.RSI_SCHEDULER_INTERVAL_MS 透传（调度器 start 本就读此 env）
 *
 * 迁移语义：首次启动（无 DB 行）→ env 种子写入 DB；后续启动（有 DB 行）→ DB 为真相源，env 变化不再覆盖。
 */
import type { SchedulerConfig } from '../services/rsi/scheduler.service.js';
import type { Db } from '../repositories/db.js';

/** 持久化配置形状：SchedulerConfig + intervalMs（intervalMs 经 env 透传，不进 SchedulerConfig） */
interface PersistedSchedulerConfig extends SchedulerConfig {
  intervalMs?: number;
}

const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MIN_INTERVAL_MS = 60 * 60 * 1000;

/** 从 env 采集调度器配置种子（env→DB 迁移的数据源） */
function collectEnvConfig(): PersistedSchedulerConfig {
  const cfg: PersistedSchedulerConfig = {};
  if (process.env.RSI_CRON) cfg.cron = process.env.RSI_CRON;
  if (process.env.RSI_SCHEDULER_ENABLED !== undefined) {
    cfg.enabled = process.env.RSI_SCHEDULER_ENABLED !== 'false';
  }
  if (process.env.RSI_SCHEDULER_INTERVAL_MS) {
    const ms = Number(process.env.RSI_SCHEDULER_INTERVAL_MS);
    if (Number.isFinite(ms)) cfg.intervalMs = ms;
  }
  if (process.env.RSI_MAX_AUTO_ROUNDS) {
    const n = Number(process.env.RSI_MAX_AUTO_ROUNDS);
    if (Number.isFinite(n)) cfg.maxAutoRounds = n;
  }
  if (process.env.RSI_MAX_AUTO_WALL_MS) {
    const n = Number(process.env.RSI_MAX_AUTO_WALL_MS);
    if (Number.isFinite(n)) cfg.maxAutoWallMs = n;
  }
  if (process.env.RSI_MAX_CONSECUTIVE_FAILURES) {
    const n = Number(process.env.RSI_MAX_CONSECUTIVE_FAILURES);
    if (Number.isFinite(n)) cfg.maxConsecFailures = n;
  }
  if (process.env.RSI_DISPATCH === 'sse' || process.env.RSI_DISPATCH === 'bridge') {
    cfg.dispatch = process.env.RSI_DISPATCH;
  }
  if (process.env.RSI_MODEL_ROTATION) cfg.modelRotation = process.env.RSI_MODEL_ROTATION;
  if (process.env.RSI_BASE_URL) cfg.baseUrl = process.env.RSI_BASE_URL;
  return cfg;
}

/** 从持久化配置提取 SchedulerConfig（去掉 intervalMs，它经 env 透传） */
function toSchedulerConfig(config: PersistedSchedulerConfig): SchedulerConfig {
  const result: SchedulerConfig = {};
  if (config.cron !== undefined) result.cron = config.cron;
  if (config.enabled !== undefined) result.enabled = config.enabled;
  if (config.maxWallMs !== undefined) result.maxWallMs = config.maxWallMs;
  if (config.maxAutoRounds !== undefined) result.maxAutoRounds = config.maxAutoRounds;
  if (config.maxAutoWallMs !== undefined) result.maxAutoWallMs = config.maxAutoWallMs;
  if (config.maxConsecFailures !== undefined) result.maxConsecFailures = config.maxConsecFailures;
  if (config.dispatch !== undefined) result.dispatch = config.dispatch;
  if (config.modelRotation !== undefined) result.modelRotation = config.modelRotation;
  if (config.baseUrl !== undefined) result.baseUrl = config.baseUrl;
  return result;
}

/**
 * env→DB 迁移 + DB 读回。
 * 首次启动（无 DB 行）：env 种子写入 DB（env→DB 迁移）。
 * 后续启动（有 DB 行）：DB 为真相源，env 变化不再覆盖。
 * intervalMs 透传到 process.env 供调度器 start 读取。
 */
export function migrateSchedulerConfig(db: Db): SchedulerConfig {
  const envConfig = collectEnvConfig();

  // 读 DB 现有配置
  let persisted: PersistedSchedulerConfig | null = null;
  try {
    const row = db.get<{ config_json: string }>('SELECT config_json FROM scheduler_config WHERE id = 1');
    if (row?.config_json) persisted = JSON.parse(row.config_json) as PersistedSchedulerConfig;
  } catch {
    // 表尚未建（旧库），走迁移分支
  }

  let config: PersistedSchedulerConfig;
  if (persisted) {
    // DB 为真相源
    config = persisted;
  } else {
    // env→DB 迁移：无 DB 行时写入 env 种子（或空配置）
    config = envConfig;
    try {
      db.run(
        `INSERT INTO scheduler_config (id, config_json, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`,
        [JSON.stringify(config), Date.now()],
      );
    } catch {
      // 迁移失败不影响启动（调度器用 env/默认配置）
    }
  }

  // intervalMs 透传到 env（调度器 start 直接读 process.env.RSI_SCHEDULER_INTERVAL_MS）
  const intervalMs = config.intervalMs ?? DEFAULT_INTERVAL_MS;
  const clamped = Number.isFinite(intervalMs) && intervalMs >= MIN_INTERVAL_MS
    ? intervalMs
    : MIN_INTERVAL_MS;
  process.env.RSI_SCHEDULER_INTERVAL_MS = String(clamped);

  return toSchedulerConfig(config);
}