/**
 * 管理面管理员令牌（D27）。
 *
 * 为什么不放进 `config/env.ts`：该文件已顶到行数棘轮上限（只许缩不许涨），
 * 而管理面鉴权又是一个必须显式落地的配置项。这里用独立模块读取，语义与
 * `config/env.ts` 一致：取值 trim，空串 = 未配置（仅 loopback 可访问管理面）。
 */

export function readAdminToken(source: NodeJS.ProcessEnv = process.env): string {
  return (source.ADMIN_TOKEN ?? '').trim();
}
