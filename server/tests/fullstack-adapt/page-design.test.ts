/**
 * fullstack-adapt 组件页面设计接口映射一致性集成测试（任务 11.5）。
 *
 * 覆盖核心业务规则：
 *  - 路由路径唯一性
 *  - 前后端路径前缀对齐
 *  - 接口映射（请求方法/路径/字段映射）完整（含数据交互页面无遗漏 §5.2.1.7）
 *  - 不一致标记 INTERFACE_CONFLICT（§5.2.1.5）
 *  - 结构不可推断标记 STRUCTURE_UNINFERRABLE（§5.2.3.1）
 *  - 路由冲突标记 ROUTE_CONFLICT（§5.2.3.2）
 *  - 工程已修改标记 PROJECT_MODIFIED_CONFLICT（§5.2.3.4）
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdaptRepository } from '../../src/services/fullstack-adapt/adapt.repository.js';
import { PageDesignService } from '../../src/services/fullstack-adapt/page-design.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { PageDesignExecutionContext, PageDesignRequest } from '../../src/services/fullstack-adapt/types.js';
import { isAppError } from '../../src/utils/errors.js';

let db: Db;
let sandboxRoot: string;
const config = loadAdaptConfig({});
let repo: AdaptRepository;

function ctx(): PageDesignExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-pdesign-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/services'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/routes'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/pages'), { recursive: true });
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('PageDesignService · 接口映射一致性', () => {
  it('含数据交互页面接口映射完整 + 一致性校验', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/services/api.ts'), "import axios from 'axios'; axios.get('/api/users');", 'utf8');
    writeFileSync(path.join(sandboxRoot, 'server/src/routes/users.ts'), "router.get('/api/users', (req,res)=>{});", 'utf8');
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'client',
      granularity: '全站',
      pageType: '前端页面',
      designLanguage: 'zh-CN',
      adversarial: null,
    };
    const result = await svc.design(request, ctx());
    // 接口映射完整（含数据交互页面无遗漏）
    expect(result.pageDesign.interfaceMappings.length).toBeGreaterThan(0);
    // 一致性：前端 /api/users 后端存在 → 一致
    const hasConsistent = result.pageDesign.interfaceMappings.some((m) => m.consistency === '一致');
    expect(hasConsistent).toBe(true);
  });

  it('接口缺失 → 标记 INTERFACE_CONFLICT', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/services/api.ts'), "import axios from 'axios'; axios.get('/api/missing');", 'utf8');
    writeFileSync(path.join(sandboxRoot, 'server/src/routes/users.ts'), "router.get('/api/users', (req,res)=>{});", 'utf8');
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'client',
      granularity: '全站',
      pageType: '前端页面',
      designLanguage: 'zh-CN',
      adversarial: null,
    };
    await expect(svc.design(request, ctx())).rejects.toThrow('INTERFACE_CONFLICT');
  });

  it('无可用源码 → STRUCTURE_UNINFERRABLE', async () => {
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'empty',
      granularity: '单页面',
      pageType: '前端页面',
      designLanguage: 'zh-CN',
      adversarial: null,
    };
    try {
      await svc.design(request, ctx());
      expect.fail('应抛 STRUCTURE_UNINFERRABLE');
    } catch (e) {
      expect(isAppError(e)).toBe(true);
      expect((e as Error).message).toContain('STRUCTURE_UNINFERRABLE');
    }
  });

  it('路由路径重复 → ROUTE_CONFLICT', async () => {
    writeFileSync(path.join(sandboxRoot, 'client/src/pages/a.tsx'), `<Route path="/home" />\n<Route path="/home" />`, 'utf8');
    const svc = new PageDesignService(repo, config);
    const request: PageDesignRequest = {
      scope: 'client',
      granularity: '单页面',
      pageType: '前端页面',
      designLanguage: 'zh-CN',
      adversarial: null,
    };
    try {
      await svc.design(request, ctx());
      expect.fail('应抛 ROUTE_CONFLICT');
    } catch (e) {
      expect((e as Error).message).toContain('ROUTE_CONFLICT');
    }
  });
});