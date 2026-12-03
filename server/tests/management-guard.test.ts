/**
 * 管理面鉴权（D27）判据。
 *
 * 两层覆盖：
 *  1. 中间件行为：配置 token 时错误/缺失一律 403、正确 header 放行；未配置 token
 *     时只有 loopback 放行，非回环一律 403。
 *  2. 接线：MCP / 插件 / 检查点 / 沙箱授权路由必须真的挂上 guard —— 单测全绿但
 *     忘了 mount 的情况，只有静态断言能发现（与 config-host.test 的口径一致）。
 */

import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { managementGuard } from '../src/middlewares/management-guard.js';
import { readAdminToken } from '../src/config/admin-token.js';
import { errorHandler } from '../src/middlewares/error-handler.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const routesDir = path.resolve(here, '..', 'src', 'routes');

function guardedApp(options: Parameters<typeof managementGuard>[0] = {}) {
  const app = express();
  app.get('/mgmt', managementGuard(options), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('managementGuard 行为', () => {
  it('ADMIN_TOKEN 未设置 = 空串；设置后 trim', () => {
    expect(readAdminToken({} as NodeJS.ProcessEnv)).toBe('');
    expect(readAdminToken({ ADMIN_TOKEN: '  tok  ' } as NodeJS.ProcessEnv)).toBe('tok');
  });

  it('未配置 token 时本机（loopback）放行', async () => {
    const res = await request(guardedApp({ adminToken: '', isLoopback: () => true })).get('/mgmt');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('未配置 token 时非回环地址返回 403（fail-closed）', async () => {
    const res = await request(guardedApp({ adminToken: '', isLoopback: () => false })).get('/mgmt');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MANAGEMENT_FORBIDDEN');
  });

  it('配置 token 后缺失/错误分别返回 403，正确 header 放行', async () => {
    const app = guardedApp({ adminToken: 's3cret-token', isLoopback: () => true });

    const missing = await request(app).get('/mgmt');
    expect(missing.status).toBe(403);

    const wrong = await request(app).get('/mgmt').set('X-Codelens-Admin-Token', 'nope');
    expect(wrong.status).toBe(403);

    const ok = await request(app).get('/mgmt').set('X-Codelens-Admin-Token', 's3cret-token');
    expect(ok.status).toBe(200);
  });

  it('配置 token 后 Authorization: Bearer 也可通过', async () => {
    const app = guardedApp({ adminToken: 's3cret-token', isLoopback: () => false });
    const res = await request(app).get('/mgmt').set('Authorization', 'Bearer s3cret-token');
    expect(res.status).toBe(200);
  });

  it('配置 token 后，回环来源也必须携带正确 token（不再本机免密）', async () => {
    const res = await request(guardedApp({ adminToken: 's3cret-token', isLoopback: () => true })).get('/mgmt');
    expect(res.status).toBe(403);
  });
});

describe('管理面路由已挂 guard（接线判据）', () => {
  const files = [
    'mcp.routes.ts',
    'plugins.routes.ts',
    'checkpoints.routes.ts',
    'sandbox-grants.routes.ts',
  ];

  for (const file of files) {
    it(`${file} 必须使用 managementGuard`, () => {
      const src = readFileSync(path.join(routesDir, file), 'utf8');
      expect(src).toMatch(/managementGuard\(\)/);
    });
  }

  it('sandbox-permissions 的 PUT 写面必须使用 managementGuard', () => {
    const src = readFileSync(path.join(routesDir, 'sandbox-permissions.routes.ts'), 'utf8');
    expect(src).toMatch(/router\.put\(\s*'\/'\s*,\s*managementGuard\(\),/);
  });
});
