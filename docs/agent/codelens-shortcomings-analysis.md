# Codelens 全栈工程不足之处 — 分析报告

> 分析日期：2026-12-01
> 范围：全栈工程开发（前端 client/ + 后端 server/src/ + 配置 + 测试 + 文档 + 安全）
> 方法：证据导向——基于代码实况实测验证，不猜测，不采信代理自报
> 执行角色：agent-developer skill

## 结论

Codelens 全栈工程存在 **5 项不足**，已验证 4 个维度无问题。

## 不足之处（按严重程度排序）

### 不足 1：server 行数棘轮越线 5 处（CRITICAL）

**证据**：`node scripts/check-file-size.mjs` 实测输出

| 文件 | 实际行数 | 棘轮上限 | 超出 | 类型 |
|------|---------|---------|------|------|
| `server/src/config/env.ts` | 449 | 433 | 16 | 存量涨了（违反"只许缩不许涨"） |
| `server/src/repositories/schema.ts` | 663 | 629 | 34 | 存量涨了 |
| `server/src/runtime.ts` | 517 | 483 | 34 | 存量涨了 |
| `server/src/services/fullstack-adapt/fullstack-adversary.service.ts` | 319 | — | — | 新文件未登记到棘轮清单 |
| `server/tests/post-sync-verify.unit.test.ts` | 569 | — | — | 新文件未登记到棘轮清单 |

**影响**：导致 `tests/self-upgrade/file-size-ratchet.test.ts` 失败（1 failed / 32 passed）。CI 行数棘轮闸 FAIL。

**根因**：3 个存量文件在豁免清单内但行数增长（违反清单注释"只许缩不许涨"）；2 个新文件未登记到 `file-size-baseline.json`。

**依据**：`scripts/file-size-baseline.json` 第 2 行注释——"存量按现状封顶只许缩不许涨，增量一律 ≤300"。

### 不足 2：前端组件存量过大 10 个（HIGH）

**证据**：实测 client 组件行数（`Get-Content | Measure-Object -Line`）

| 文件 | 行数 | 棘轮 ceiling |
|------|------|-------------|
| `client/src/components/agent/RsiDashboardModal.tsx` | 826 | 907 |
| `client/src/components/agent/AuditView.tsx` | 568 | 618 |
| `client/src/components/agent/JudgePanelModal.tsx` | 564 | 650 |
| `client/src/components/settings/ModelMarket.tsx` | 488 | — |
| `client/src/components/layout/ToolSkillModal.tsx` | 405 | — |
| `client/src/components/settings/ProviderZone.tsx` | 379 | — |
| `client/src/components/agent/ToolApprovalBar.tsx` | 341 | 371 |
| `client/src/components/settings/ModelCapabilityPanel.tsx` | 321 | — |
| `client/src/components/agent/AgentMessageItem.tsx` | 315 | 349 |
| `client/src/components/agent/AgentWorkbench.tsx` | 306 | 345 |

**说明**：这些在 `file-size-baseline.json` 存量豁免清单内（有 ceiling，check-file-size.mjs 不报越线），但实际行数远超 300 行上限。最大的 826 行（RsiDashboardModal）是 300 行上限的 2.75 倍。清单注释承认"存量过大"，只许缩不许涨。

**影响**：组件过大导致可维护性差、单文件职责不清、测试困难。

### 不足 3：文档过时——手册 §10 调度（MEDIUM）

**证据**：`docs/agent/CODELENS-MANUAL.md` 第 238 行

```
- **调度未实现**：`src/` 内没有任何地方启动 `self-upgrade-loop.ts`；只有只读 `rsi-tick`。
```

**实际代码**（实测验证）：
- `server/src/app.ts:197-199` 已启动 `runtime.scheduler.start({ cron: '0 */6 * * *' })`
- `server/src/runtime.ts:160` 已装配单例 `new RsiSchedulerService(db)`
- `server/src/routes/rsi-scheduler.routes.ts` 有 trigger/status 端点

**影响**：文档读数过时，误导开发者——让开发者以为调度未实现，实际已接线。这是文档与代码不同步的工程不足。

### 不足 4：server 侧 any 强转 22 处（MEDIUM）

**证据**：`Select-String` 实测统计

- server src：**22 处** `any` 强转（`: any` / `as any` / `<any>` / `any[]`）
- client src：**0 处**

**说明**：tsconfig 两边都 `strict: true, noUnusedLocals: true`，但 server 侧有 22 处 any 强转绕过类型检查。client 侧 0 处——前端类型安全优于后端。

**影响**：any 强转绕过类型检查，可能隐藏类型错误，降低运行时安全性。

### 不足 5：server 测试覆盖缺口 3 个服务（MEDIUM）
**证据**：实测 `tests/` 目录扫描

| 服务目录 | 测试文件数 |
|---------|-----------|
| `src/services/artifacts` | 0 |
| `src/services/fullstack-adapt` | 0 |
| `src/services/tx` | 0 |

**影响**：3 个服务无测试覆盖，变更无安全网。

## 已验证无问题的维度

| 维度 | 实测结果 | 判定 |
|------|---------|------|
| 安全（密钥硬编码） | 0 处 | 无问题 ✓ |
| 错误处理（空 catch） | 0 处 | 无问题 ✓ |
| 前端 API 层 any/硬编码 | 0 处 | 无问题 ✓ |
| tsconfig 严格模式 | server + client 都 strict + noUnusedLocals | 无问题 ✓ |
| client 测试 | 26 files / 220 passed | 无问题 ✓ |
| client build | dist/index.html 存在 | 无问题 ✓ |
| 沙箱环境 | rootConfigured: true, writable: true | 无问题 ✓ |

## 数据口径

- 行数棘轮：`node scripts/check-file-size.mjs` 实测（766 文件扫描）
- 组件行数：`Get-Content | Measure-Object -Line` 实测
- any 强转：`Select-String` 正则统计
- 测试覆盖：`Get-ChildItem tests\ -Recurse -Filter *服务名*.test.ts` 统计
- 文档同步：grep 手册 + 读 app.ts/runtime.ts 实测对比
- tsconfig：读 tsconfig.json 实测