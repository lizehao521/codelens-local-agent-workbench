/**
 * 进化产品端点 —— 把 UpdateReadService 的读数暴露给前端进化产品面板。
 * D2（路由层，用户已确认可实施）。复用 /api/v1 前缀 + 统一错误体 { error: { code, message } }。
 */
import { Router } from 'express';
import { UpdateReadService } from '../services/agent/update-read.service.js';
import type { Db } from '../repositories/db.js';

export function createRsiProductRoutes({ db }: { db: Db }) {
  const router = Router();
  // 无状态读数服务，lazy 构造单例（Db 由 deps 注入）
  let svc: UpdateReadService | null = null;
  const getSvc = (): UpdateReadService => {
    if (!svc) svc = new UpdateReadService(db);
    return svc;
  };

  // GET /api/v1/rsi/product/coverage —— 四维覆盖读数（Act/Judge/Memory/Update）
  // 挂载用 /rsi 前缀（与 rsi-apply/rsi-proposals 同范式，Express 5 已验证可匹配）。
  router.get('/product/coverage', (_req, res) => {
    try {
      res.json(getSvc().dimensionCoverage());
    } catch (e) {
      res.status(500).json({ error: { code: 'UPDATE_READ_ERROR', message: e instanceof Error ? e.message : String(e) } });
    }
  });

  // GET /api/v1/rsi/product/update-chain?session= —— Update 链路证据（判决→π'→下一 Act）
  router.get('/product/update-chain', (req, res) => {
    const sessionId = String(req.query.session ?? '');
    if (!sessionId) {
      res.status(400).json({ error: { code: 'MISSING_SESSION', message: 'session 必填' } });
      return;
    }
    try {
      res.json(getSvc().updateChainEvidence(sessionId));
    } catch (e) {
      res.status(500).json({ error: { code: 'UPDATE_READ_ERROR', message: e instanceof Error ? e.message : String(e) } });
    }
  });

  return router;
}