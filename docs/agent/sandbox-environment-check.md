# Codelens 沙箱环境检查 — 验证文档

> 验证日期：2026-12-01
> 验证对象：Codelens 沙箱环境是否有问题
> 方法：证据导向——实测 health 端点 sandbox 字段 + sandbox-permissions/grants 端点 + capabilities sandbox 条目

## 结论

**沙箱环境没有问题。** 所有沙箱组件正常。

## 实测数据

### 1. health 端点 sandbox 字段

- endpoint: `GET /api/health`
- 结果：
  - `status: ok`
  - `sandbox.rootConfigured: true`（沙箱根已配置 = `server/workspace`）
  - `sandbox.writable: true`（真实写入探测通过——`probeSandboxWritable` 写一次返回 true）
  - `db.ok: true`
  - `db.tables: 36 / 29`

### 2. sandbox-permissions 端点

- endpoint: `GET /api/v1/sandbox-permissions`
- 结果：HTTP 200
- 响应：`{"allowDirs":[],"autoApprove":{"fsDestructive":true,"purge":true,"httpWrite":true}}`
- 说明：无额外授权目录；自动审批配置正常（fsDestructive/purge/httpWrite 均 true）

### 3. sandbox-grants 端点

- endpoint: `GET /api/v1/sandbox-grants`
- 结果：HTTP 200
- 响应：返回 1 个 grant（`deliverables` 目录授权记录）
- 说明：沙箱授权机制正常

### 4. capabilities sandbox 条目

- endpoint: `GET /api/v1/capabilities`
- 结果：sandbox 条目 `enabled: true, wired: true`
- detail: "沙箱根目录可写，fs.* 写入通道正常"
- 说明：沙箱能力已启用且接线正常

## 沙箱机制说明（基于代码实况）

- 沙箱根：`server/workspace`（env.ts 默认 `SANDBOX_ROOT` = `<server root>/workspace`）
- 可写探测：`probeSandboxWritable`（sandbox-probe.ts）——真实写一次 `.codelens/health-probe` 文件，不是 stat
- health 判定：`sandboxConfigured && !sandboxWritable` → degraded；当前 `rootConfigured && writable` → ok
- 权限服务：`SandboxPermissionService`（内存缓存 + 持久化 + 安全校验）
- 授权服务：`SandboxGrantService`（按目录授权，首次访问弹一次）

## 未发现的问题

- 沙箱根未配置：否（rootConfigured: true）
- 沙箱不可写：否（writable: true）
- sandbox-permissions 端点异常：否（HTTP 200）
- sandbox-grants 端点异常：否（HTTP 200）
- capabilities sandbox 条目异常：否（enabled + wired）

## 环境约束（非沙箱问题）

| 约束 | 说明 | 是否影响沙箱 |
|------|------|------------|
| 进程管理器清理长运行 node 进程 | 运行超过 ~5-7 分钟的 node 进程被清理 | 否（沙箱是目录权限机制，不依赖长运行进程） |
| 8080 端口被 tsx dev 占用 | 进程管理器托管 tsx dev 自动重启 | 否（沙箱是文件系统机制，与端口无关） |

## 数据口径

- health 端点：2026-12-01 curl 实测 + node 解析
- sandbox-permissions/grants 端点：2026-12-01 curl 实测
- capabilities 端点：2026-12-01 curl 实测
- 代码依据：sandbox-probe.ts / sandbox-permission.service.ts / health.controller.ts / env.ts 实读