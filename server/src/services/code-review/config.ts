/**
 * code-review 组件类型安全配置。
 *
 * ReviewConfig 消费 env 单例字段（process.env 或等价记录），
 * 所有字段有默认值，测试环境可被打红（C3：默认值也是判据）。
 *
 * 本文件是 ReviewDimension / Severity 的唯一定义来源；
 * env.ts 的 AppConfig 经 `import type` 引用此处类型（类型擦除，无运行时环）；
 * types.ts re-export 此处定义供服务层统一消费。
 *
 * CODE_REVIEW_SCHEMA / ReviewAppConfig / mapReviewConfig 是 env.ts 的
 * CODE_REVIEW_* zod 字段、AppConfig 字段与 buildConfig 映射的唯一定义来源，
 * 供 env.ts 以展开方式合并（file-size 棘轮：把净增压在 config.ts 侧，env.ts 只留 4 行引用）。
 */
import { z } from 'zod';

/** 六维度审查维度。 */
export type ReviewDimension = '语法正确性' | '类型安全' | '代码风格' | '安全模式' | '死代码' | '圈复杂度';

/** 严重级别。 */
export type Severity = '阻塞' | '重要' | '建议';

/** 类型安全配置对象：全部 readonly，所有字段有默认值。 */
export interface ReviewConfig {
  readonly dimensions: Readonly<Record<ReviewDimension, boolean>>;
  readonly severityThreshold: Severity;
  readonly adversaryRounds: number;
  readonly disputeThreshold: number;
  readonly commentLanguage: string;
  readonly confirmTimeoutMs: number;
  readonly maxFileBytes: number;
}

/**
 * CODE_REVIEW_* 的 zod schema 片段（7 字段，与 env.ts 原 envSchema 内定义一致）。
 * env.ts 以 `z.object({ ...base, ...CODE_REVIEW_SCHEMA })` 合并。
 */
export const CODE_REVIEW_SCHEMA = {
  CODE_REVIEW_DIMENSIONS: z.string().default('{"语法正确性":true,"类型安全":true,"代码风格":true,"安全模式":true,"死代码":true,"圈复杂度":true}'),
  CODE_REVIEW_SEVERITY_THRESHOLD: z.enum(['阻塞', '重要', '建议']).default('建议'),
  CODE_REVIEW_ADVERSARY_ROUNDS: z.coerce.number().int().min(1).max(10).default(3),
  CODE_REVIEW_ADVERSARY_DISPUTE_THRESHOLD: z.coerce.number().int().min(1).max(100).default(20),
  CODE_REVIEW_COMMENT_LANGUAGE: z.string().max(16).default('zh-CN'),
  CODE_REVIEW_CONFIRM_TIMEOUT_MS: z.coerce.number().int().min(60000).max(7200000).default(1800000),
  CODE_REVIEW_MAX_FILE_BYTES: z.coerce.number().int().min(1).max(1048576).default(1048576),
} as const;

/** CODE_REVIEW_* 经 zod 解析后的字段类型（供 mapReviewConfig 入参标注）。 */
export type CodeReviewEnvFields = z.infer<z.ZodObject<typeof CODE_REVIEW_SCHEMA>>;

/** AppConfig 中 code-review 段的字段定义（7 字段，env.ts 的 AppConfig extends 此接口）。 */
export interface ReviewAppConfig {
  reviewDimensions: Record<ReviewDimension, boolean>;
  reviewSeverityThreshold: Severity;
  reviewAdversaryRounds: number;
  reviewDisputeThreshold: number;
  reviewCommentLanguage: string;
  reviewConfirmTimeoutMs: number;
  reviewMaxFileBytes: number;
}

/**
 * 从 zod 解析后的 env 数据构建 ReviewAppConfig 段。
 * 与 env.ts 原 buildConfig 内 7 行映射逐字段等价。
 */
export function mapReviewConfig(env: CodeReviewEnvFields): ReviewAppConfig {
  return {
    reviewDimensions: JSON.parse(env.CODE_REVIEW_DIMENSIONS) as Record<ReviewDimension, boolean>,
    reviewSeverityThreshold: env.CODE_REVIEW_SEVERITY_THRESHOLD,
    reviewAdversaryRounds: env.CODE_REVIEW_ADVERSARY_ROUNDS,
    reviewDisputeThreshold: env.CODE_REVIEW_ADVERSARY_DISPUTE_THRESHOLD,
    reviewCommentLanguage: env.CODE_REVIEW_COMMENT_LANGUAGE,
    reviewConfirmTimeoutMs: env.CODE_REVIEW_CONFIRM_TIMEOUT_MS,
    reviewMaxFileBytes: env.CODE_REVIEW_MAX_FILE_BYTES,
  };
}

const DEFAULT_REVIEW_DIMENSIONS: Readonly<Record<ReviewDimension, boolean>> = {
  语法正确性: true,
  类型安全: true,
  代码风格: true,
  安全模式: true,
  死代码: true,
  圈复杂度: true,
};

const SEVERITY_VALUES: readonly Severity[] = ['阻塞', '重要', '建议'];

/** 解析正整数；非法或缺失回落默认值。 */
function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * 从环境变量记录构建 ReviewConfig。所有字段有默认值。
 * 消费 env 单例字段（CODE_REVIEW_*），解析 JSON 维度开关。
 * 解析失败保留默认值，不抛错（配置容错）。
 */
export function loadReviewConfig(env: Readonly<Record<string, string | undefined>>): ReviewConfig {
  const rawDimensions = env.CODE_REVIEW_DIMENSIONS;
  let dimensions: Record<ReviewDimension, boolean> = { ...DEFAULT_REVIEW_DIMENSIONS };
  if (rawDimensions) {
    try {
      const parsed = JSON.parse(rawDimensions) as Partial<Record<ReviewDimension, boolean>>;
      (Object.keys(DEFAULT_REVIEW_DIMENSIONS) as ReviewDimension[]).forEach((key) => {
        const value = parsed[key];
        if (typeof value === 'boolean') dimensions[key] = value;
      });
    } catch {
      // JSON 解析失败保留默认值维度开关
    }
  }
  const rawSeverity = env.CODE_REVIEW_SEVERITY_THRESHOLD;
  const severityThreshold: Severity = SEVERITY_VALUES.includes(rawSeverity as Severity)
    ? (rawSeverity as Severity)
    : '建议';
  return {
    dimensions,
    severityThreshold,
    adversaryRounds: parsePositiveInt(env.CODE_REVIEW_ADVERSARY_ROUNDS, 3),
    disputeThreshold: parsePositiveInt(env.CODE_REVIEW_ADVERSARY_DISPUTE_THRESHOLD, 20),
    commentLanguage: env.CODE_REVIEW_COMMENT_LANGUAGE ?? 'zh-CN',
    confirmTimeoutMs: parsePositiveInt(env.CODE_REVIEW_CONFIRM_TIMEOUT_MS, 1800000),
    maxFileBytes: parsePositiveInt(env.CODE_REVIEW_MAX_FILE_BYTES, 1048576),
  };
}