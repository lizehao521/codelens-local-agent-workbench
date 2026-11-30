/**
 * post-sync-verify 组件类型安全配置。
 *
 * VerifyConfig 消费 env 单例字段（process.env 或等价记录），
 * 所有字段有默认值，测试环境可被打红（C3：默认值也是判据）。
 *
 * 遵循 fullstack-adapt/config.ts 模式：
 *  - POST_SYNC_VERIFY_SCHEMA 是 env.ts 的 POST_SYNC_VERIFY_* zod 字段的唯一定义来源，
 *    供 env.ts 以展开方式合并（file-size 棘轮：净增压在 config.ts 侧，env.ts 只留引用行）。
 *  - PostSyncVerifyConfig 是 env.ts AppConfig extends 的字段定义来源。
 *  - mapPostSyncVerifyConfig 是 zod 解析后 env 数据 → PostSyncVerifyConfig 段的映射。
 *  - loadVerifyConfig 是服务层直接消费原始 env 记录的纯函数（解析失败保留默认值不抛错）。
 */

import { z } from 'zod';

/** 类型安全配置对象：全部 readonly，所有字段有默认值。 */
export interface VerifyConfig {
  readonly reportPath: string;
  readonly outputDir: string;
  readonly timeoutMs: number;
}

/**
 * POST_SYNC_VERIFY_* 的 zod schema 片段（3 字段）。
 * env.ts 以 `z.object({ ...base, ...POST_SYNC_VERIFY_SCHEMA })` 合并。
 */
export const POST_SYNC_VERIFY_SCHEMA = {
  POST_SYNC_VERIFY_REPORT_PATH: z.string().default('codelens-sync-and-status-report.md'),
  POST_SYNC_VERIFY_OUTPUT_DIR: z.string().default(''),
  POST_SYNC_VERIFY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
} as const;

/** POST_SYNC_VERIFY_* 经 zod 解析后的字段类型（供 mapPostSyncVerifyConfig 入参标注）。 */
export type PostSyncVerifyEnvFields = z.infer<z.ZodObject<typeof POST_SYNC_VERIFY_SCHEMA>>;

/** AppConfig 中 post-sync-verify 段的字段定义（3 字段，env.ts 的 AppConfig extends 此接口）。 */
export interface PostSyncVerifyConfig {
  postSyncVerifyReportPath: string;
  postSyncVerifyOutputDir: string;
  postSyncVerifyTimeoutMs: number;
}

/**
 * 从 zod 解析后的 env 数据构建 PostSyncVerifyConfig 段。
 * 与 env.ts buildConfig 内 3 行映射逐字段等价。
 */
export function mapPostSyncVerifyConfig(env: PostSyncVerifyEnvFields): PostSyncVerifyConfig {
  return {
    postSyncVerifyReportPath: env.POST_SYNC_VERIFY_REPORT_PATH,
    postSyncVerifyOutputDir: env.POST_SYNC_VERIFY_OUTPUT_DIR,
    postSyncVerifyTimeoutMs: env.POST_SYNC_VERIFY_TIMEOUT_MS,
  };
}

/** 解析超时毫秒数；非法或缺失回落默认值（范围 1000-120000）。 */
function parseTimeoutMs(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1000 && n <= 120000 ? n : fallback;
}

/**
 * 从环境变量记录构建 VerifyConfig。所有字段有默认值。
 * 消费 env 单例字段（POST_SYNC_VERIFY_*），解析失败保留默认值，不抛错（配置容错）。
 *
 * 完成标准判据：
 *  - loadVerifyConfig({}) 返回 { reportPath: 'codelens-sync-and-status-report.md', outputDir: '', timeoutMs: 60000 }
 *  - loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: 'not-a-number' }) 回落默认值 60000
 */
export function loadVerifyConfig(env: Readonly<Record<string, string | undefined>>): VerifyConfig {
  return {
    reportPath: env.POST_SYNC_VERIFY_REPORT_PATH ?? 'codelens-sync-and-status-report.md',
    outputDir: env.POST_SYNC_VERIFY_OUTPUT_DIR ?? '',
    timeoutMs: parseTimeoutMs(env.POST_SYNC_VERIFY_TIMEOUT_MS, 60000),
  };
}