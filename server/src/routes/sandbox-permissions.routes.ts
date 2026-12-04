/** Sandbox permission routes: GET / PUT /api/v1/sandbox-permissions. */

import { Router } from 'express';
import type { SandboxPermissionsController } from '../controllers/sandbox-permissions.controller.js';
import { managementGuard } from '../middlewares/management-guard.js';

export function createSandboxPermissionsRoutes(controller: SandboxPermissionsController): Router {
  const router = Router();
  router.get('/', (req, res) => controller.get(req, res));
  // 写面会改变沙箱边界（越界目录/命令权限），必须走管理鉴权（D27）。
  router.put('/', managementGuard(), (req, res) => controller.put(req, res));
  return router;
}
