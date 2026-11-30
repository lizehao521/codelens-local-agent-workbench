/**
 * fullstack-adapt 组件五维度检查器单元测试（任务 11.1）。
 *
 * 覆盖 5 个维度检查器：输入构造的 ScannedFile[] + AdaptConfig，
 * 验证输出 AdaptChange[] 的 filePath/line/dimension/level/description/changeType 字段完整且分级正确。
 */

import { describe, expect, it } from 'vitest';
import { checkDirectoryStructure } from '../../src/services/fullstack-adapt/dimension-checkers/directory-structure.checker.js';
import { checkConfigConsistency } from '../../src/services/fullstack-adapt/dimension-checkers/config-consistency.checker.js';
import { checkInterfaceContract } from '../../src/services/fullstack-adapt/dimension-checkers/interface-contract.checker.js';
import { checkDependencyAlignment } from '../../src/services/fullstack-adapt/dimension-checkers/dependency-alignment.checker.js';
import { checkRouteMapping } from '../../src/services/fullstack-adapt/dimension-checkers/route-mapping.checker.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { ScannedFile } from '../../src/services/fullstack-adapt/adapt-file-scanner.js';

const config = loadAdaptConfig({});

function file(relativePath: string, layer: '前端层' | '后端层', content: string): ScannedFile {
  return { relativePath, absolutePath: relativePath, layer, extension: relativePath.slice(relativePath.lastIndexOf('.')), size: content.length, content };
}

describe('维度检查器 · 目录结构', () => {
  it('缺失必要目录 → 必要级别变更，字段完整', () => {
    const files: ScannedFile[] = [
      file('client/src/components/a.tsx', '前端层', 'export const a = 1;'),
      file('server/src/controllers/a.ts', '后端层', 'export const a = 1;'),
    ];
    const changes = checkDirectoryStructure(files, config);
    // 前端层缺 pages/hooks/services，后端层缺 services/repositories/routes/middlewares
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) {
      expect(c.dimension).toBe('目录结构');
      expect(c.level).toBe('必要');
      expect(c.filePath).toBeTruthy();
      expect(c.description).toBeTruthy();
      expect(c.changeType).toBe('新增');
      expect(c.line).toBeGreaterThan(0);
    }
  });
});

describe('维度检查器 · 配置一致性', () => {
  it('共同依赖版本不一致 → 建议级别变更', () => {
    const files: ScannedFile[] = [
      file('client/package.json', '前端层', JSON.stringify({ dependencies: { react: '18.0.0' } })),
      file('server/package.json', '后端层', JSON.stringify({ dependencies: { react: '19.0.0' } })),
    ];
    const changes = checkConfigConsistency(files, config);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]!.dimension).toBe('配置一致性');
    expect(changes[0]!.level).toBe('建议');
    expect(changes[0]!.description).toContain('react');
  });
});

describe('维度检查器 · 接口契约', () => {
  it('前端调用端点后端不存在 → 必要级别 INTERFACE_CONFLICT', () => {
    const files: ScannedFile[] = [
      file('client/src/services/api.ts', '前端层', "import axios from 'axios'; axios.get('/api/users');"),
      file('server/src/routes/users.ts', '后端层', "router.get('/api/posts', (req,res)=>{});"),
    ];
    const changes = checkInterfaceContract(files, config);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]!.dimension).toBe('接口契约');
    expect(changes[0]!.level).toBe('必要');
    expect(changes[0]!.description).toContain('INTERFACE_CONFLICT');
  });
});

describe('维度检查器 · 依赖对齐', () => {
  it('前后端依赖不一致 → 建议级别变更', () => {
    const files: ScannedFile[] = [
      file('client/package.json', '前端层', JSON.stringify({ dependencies: { react: '18.0.0' } })),
      file('server/package.json', '后端层', JSON.stringify({ dependencies: { express: '4.0.0' } })),
    ];
    const changes = checkDependencyAlignment(files, config);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]!.dimension).toBe('依赖对齐');
    expect(changes[0]!.level).toBe('建议');
  });
});

describe('维度检查器 · 路由映射', () => {
  it('前端路由重复 → 必要级别 ROUTE_CONFLICT', () => {
    const files: ScannedFile[] = [
      file('client/src/pages/a.tsx', '前端层', `<Route path="/home" />\n<Route path="/home" />`),
      file('server/src/routes/index.ts', '后端层', "router.get('/api/home', (req,res)=>{});"),
    ];
    const changes = checkRouteMapping(files, config);
    // 前端 /home 重复 → ROUTE_CONFLICT
    expect(changes.length).toBeGreaterThan(0);
    const routeConflicts = changes.filter((c) => c.description.includes('ROUTE_CONFLICT'));
    expect(routeConflicts.length).toBeGreaterThan(0);
    expect(routeConflicts[0]!.level).toBe('必要');
  });
});