/**
 * fullstack-adapt 组件类型安全配置。
 *
 * AdaptConfig 消费 env 单例字段（process.env 或等价记录），
 * 所有字段有默认值，测试环境可被打红（C3：默认值也是判据）。
 *
 * 本文件是 AdaptDimension / AdaptLevel / AdaptChangeType 的唯一定义来源；
 * env.ts 的 AppConfig 经 `import type` 引用此处类型（类型擦除，无运行时环）；
 * types.ts re-export 此处定义供服务层统一消费。
 *
 * FULLSTACK_ADAPT_SCHEMA / FullstackAdaptConfig / mapFullstackAdaptConfig 是 env.ts 的
 * FULLSTACK_ADAPT_* zod 字段、AppConfig 字段与 buildConfig 映射的唯一定义来源，
 * 供 env.ts 以展开方式合并（file-size 棘轮：把净增压在 config.ts 侧，env.ts 只留引用行）。
 */
import { z } from 'zod';

/** 五维适配维度。 */
export type AdaptDimension = '目录结构' | '配置一致性' | '接口契约' | '依赖对齐' | '路由映射';

/** 变更级别。 */
export type AdaptLevel = '必要' | '建议' | '可选';

/** 变更类型。 */
export type AdaptChangeType = '新增' | '修改' | '删除';

/** 类型安全配置对象：全部 readonly，所有字段有默认值。 */
export interface AdaptConfig {
  readonly dimensions: Readonly<Record<AdaptDimension, boolean>>;
  readonly adversaryRounds: number;
  readonly disputeThreshold: number;
  readonly confirmTimeoutMs: number;
  readonly designLanguage: string;
  readonly maxFileBytes: number;
}

/**
 * FULLSTACK_ADAPT_* 的 zod schema 片段（6 字段，与 env.ts 原 envSchema 内定义一致）。
 * env.ts 以 `z.object({ ...base, ...FULLSTACK_ADAPT_SCHEMA })` 合并。
 */
export const FULLSTACK_ADAPT_SCHEMA = {
  FULLSTACK_ADAPT_DIMENSIONS: z.string().default('{"目录结构":true,"配置一致性":true,"接口契约":true,"依赖对齐":true,"路由映射":true}'),
  FULLSTACK_ADAPT_ADVERSARY_ROUNDS: z.coerce.number().int().min(1).max(10).default(3),
  FULLSTACK_ADAPT_ADVERSARY_DISPUTE_THRESHOLD: z.coerce.number().int().min(1).max(100).default(20),
  FULLSTACK_ADAPT_CONFIRM_TIMEOUT_MS: z.coerce.number().int().min(60000).max(7200000).default(1800000),
  FULLSTACK_ADAPT_DESIGN_LANGUAGE: z.string().max(16).default('zh-CN'),
  FULLSTACK_ADAPT_MAX_FILE_BYTES: z.coerce.number().int().min(1).max(1048576).default(1048576),
} as const;

/** FULLSTACK_ADAPT_* 经 zod 解析后的字段类型（供 mapFullstackAdaptConfig 入参标注）。 */
export type FullstackAdaptEnvFields = z.infer<z.ZodObject<typeof FULLSTACK_ADAPT_SCHEMA>>;

/** AppConfig 中 fullstack-adapt 段的字段定义（6 字段，env.ts 的 AppConfig extends 此接口）。 */
export interface FullstackAdaptConfig {
  fullstackAdaptDimensions: Record<AdaptDimension, boolean>;
  fullstackAdaptAdversaryRounds: number;
  fullstackAdaptDisputeThreshold: number;
  fullstackAdaptConfirmTimeoutMs: number;
  fullstackAdaptDesignLanguage: string;
  fullstackAdaptMaxFileBytes: number;
}

/**
 * 从 zod 解析后的 env 数据构建 FullstackAdaptConfig 段。
 * 与 env.ts 原 buildConfig 内 6 行映射逐字段等价。
 */
export function mapFullstackAdaptConfig(env: FullstackAdaptEnvFields): FullstackAdaptConfig {
  return {
    fullstackAdaptDimensions: JSON.parse(env.FULLSTACK_ADAPT_DIMENSIONS) as Record<AdaptDimension, boolean>,
    fullstackAdaptAdversaryRounds: env.FULLSTACK_ADAPT_ADVERSARY_ROUNDS,
    fullstackAdaptDisputeThreshold: env.FULLSTACK_ADAPT_ADVERSARY_DISPUTE_THRESHOLD,
    fullstackAdaptConfirmTimeoutMs: env.FULLSTACK_ADAPT_CONFIRM_TIMEOUT_MS,
    fullstackAdaptDesignLanguage: env.FULLSTACK_ADAPT_DESIGN_LANGUAGE,
    fullstackAdaptMaxFileBytes: env.FULLSTACK_ADAPT_MAX_FILE_BYTES,
  };
}

const DEFAULT_ADAPT_DIMENSIONS: Readonly<Record<AdaptDimension, boolean>> = {
  目录结构: true,
  配置一致性: true,
  接口契约: true,
  依赖对齐: true,
  路由映射: true,
};

/** 解析正整数；非法或缺失回落默认值。 */
function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * 从环境变量记录构建 AdaptConfig。所有字段有默认值。
 * 消费 env 单例字段（FULLSTACK_ADAPT_*），解析 JSON 维度开关。
 * 解析失败保留默认值，不抛错（配置容错）。
 */
export function loadAdaptConfig(env: Readonly<Record<string, string | undefined>>): AdaptConfig {
  const rawDimensions = env.FULLSTACK_ADAPT_DIMENSIONS;
  let dimensions: Record<AdaptDimension, boolean> = { ...DEFAULT_ADAPT_DIMENSIONS };
  if (rawDimensions) {
    try {
      const parsed = JSON.parse(rawDimensions) as Partial<Record<AdaptDimension, boolean>>;
      (Object.keys(DEFAULT_ADAPT_DIMENSIONS) as AdaptDimension[]).forEach((key) => {
        const value = parsed[key];
        if (typeof value === 'boolean') dimensions[key] = value;
      });
    } catch {
      // JSON 解析失败保留默认值维度开关
    }
  }
  return {
    dimensions,
    adversaryRounds: parsePositiveInt(env.FULLSTACK_ADAPT_ADVERSARY_ROUNDS, 3),
    disputeThreshold: parsePositiveInt(env.FULLSTACK_ADAPT_ADVERSARY_DISPUTE_THRESHOLD, 20),
    confirmTimeoutMs: parsePositiveInt(env.FULLSTACK_ADAPT_CONFIRM_TIMEOUT_MS, 1800000),
    designLanguage: env.FULLSTACK_ADAPT_DESIGN_LANGUAGE ?? 'zh-CN',
    maxFileBytes: parsePositiveInt(env.FULLSTACK_ADAPT_MAX_FILE_BYTES, 1048576),
  };
}