/**
 * 默认沙箱根（C3：默认值也是判据）。
 *
 * 产品部署默认仍是 `<server>/workspace`（最小权限边界）。
 * 但从源码运行的 Codelens 仓库（server 的上级同时有 .git / package.json / client）
 * 默认取仓库根（DSH 工作区模式）——否则 Agent 的 fs.* 工具只能看到
 * server/workspace，改不到 server/src、client/src、scripts 等项目文件。
 *
 * 测试环境（NODE_ENV=test）不参与仓库推断：单测的默认沙箱必须保持 workspace，
 * 避免把整个仓库根带进测试的默认路径。
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

export function defaultSandboxRoot(packageRoot: string, nodeEnv: string): string {
  if (nodeEnv === 'test') return path.join(packageRoot, 'workspace');
  const repoRoot = path.resolve(packageRoot, '..');
  const isCodelensRepo =
    existsSync(path.join(repoRoot, '.git')) &&
    existsSync(path.join(repoRoot, 'package.json')) &&
    existsSync(path.join(repoRoot, 'client', 'package.json'));
  return isCodelensRepo ? repoRoot : path.join(packageRoot, 'workspace');
}