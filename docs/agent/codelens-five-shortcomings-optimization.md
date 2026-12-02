# Codelens 五组不足之处与优化适配增强完善方案

> 日期：2026-12-01
> 范围：全栈工程开发
> 方法：证据导向——基于代码实况实测验证，每项不足附代码实况证据，每组附优化方案
> 执行角色：agent-developer skill

## 概述

基于 Codelens 全栈代码库实测验证，提出 **五组不足之处**，每组附 **优化适配增强完善方案**。

---

## 第一组：代码规模与棘轮管控失效

### 不足证据

**server 侧行数棘轮越线 5 处**（`node scripts/check-file-size.mjs` 实测）：

| 文件 | 实际行数 | 棘轮上限 | 超出 | 类型 |
|------|---------|---------|------|------|
| `server/src/config/env.ts` | 449 | 433 | 16 | 存量涨了（违反"只许缩不许涨"） |
| `server/src/repositories/schema.ts` | 663 | 629 | 34 | 存量涨了 |
| `server/src/runtime.ts` | 517 | 483 | 34 | 存量涨了 |
| `server/src/services/fullstack-adapt/fullstack-adversary.service.ts` | 319 | — | — | 新文件未登记到棘轮清单 |
| `server/tests/post-sync-verify.unit.test.ts` | 569 | — | — | 新文件未登记到棘轮清单 |

**client 侧组件存量过大 10 个**（实测行数，在豁免清单内但远超 300 行上限）：

| 文件 | 行数 |
|------|------|
| `client/src/components/agent/RsiDashboardModal.tsx` | 826 |
| `client/src/components/agent/AuditView.tsx` | 568 |
| `client/src/components/agent/JudgePanelModal.tsx` | 564 |
| `client/src/components/settings/ModelMarket.tsx` | 488 |
| `client/src/components/layout/ToolSkillModal.tsx` | 405 |
| `client/src/components/settings/ProviderZone.tsx` | 379 |
| `client/src/components/agent/ToolApprovalBar.tsx` | 341 |
| `client/src/components/settings/ModelCapabilityPanel.tsx` | 321 |
| `client/src/components/agent/AgentMessageItem.tsx` | 315 |
| `client/src/components/agent/AgentWorkbench.tsx` | 306 |

**影响**：导致 `tests/self-upgrade/file-size-ratchet.test.ts` 失败（1 failed / 32 passed）。CI 行数棘轮闸 FAIL。

### 优化适配增强完善方案

1. **server 侧 5 处越线**：
   - env.ts/schema.ts/runtime.ts：30 天内压回 ceiling 以内（env.ts 449→433 需减 16 行；schema.ts 663→629 需减 34 行；runtime.ts 517→483 需减 34 行）。优先拆分职责到独立模块，而非压缩注释
   - fullstack-adversary.service.ts 319 行 + post-sync-verify.unit.test.ts 569 行：登记到 `file-size-baseline.json`（attribution=human + 重锚 baseline.json），或拆分到 ≤300 行的多个文件
2. **client 侧 10 个存量过大组件**：制定拆分计划，按 300 行上限拆分子组件。优先级：RsiDashboardModal（826 行）→ AuditView（568）→ JudgePanelModal（564）。每拆一个从清单移除一项
3. **棘轮闸强化**：`check-file-size.mjs` 增加"新文件自动检测"逻辑——不在清单内的新文件 >300 行直接 FAIL，不依赖人工登记

---

## 第二组：文档与代码同步缺失

### 不足证据

`docs/agent/CODELENS-MANUAL.md` 第 238 行：

```
- **调度未实现**：`src/` 内没有任何地方启动 `self-upgrade-loop.ts`；只有只读 `rsi-tick`。
```

**实际代码**（实测验证）：
- `server/src/app.ts:197-199` 已启动 `runtime.scheduler.start({ cron: '0 */6 * * *' })`
- `server/src/runtime.ts:160` 已装配单例 `new RsiSchedulerService(db)`
- `server/src/routes/rsi-scheduler.routes.ts` 有 trigger/status 端点

**影响**：文档读数过时，误导开发者——让开发者以为调度未实现，实际已接线。

### 优化适配增强完善方案

1. **立即修正手册 §10**：将"调度未实现"改为"调度已接线（app.ts:197-199 启动，runtime.ts:160 装配，rsi-scheduler.routes.ts 有端点）"。attribution=human
2. **建立文档与代码同步机制**：在 `test:acceptance` 增加 `check:doc-sync` 脚本——grep 手册中的"未实现"/"TODO"/"FIXME"等断言，与代码实际状态比对，不一致则 FAIL
3. **手册 §10 改为动态引用**：调度状态改为引用 `app.ts` 启动行号，而非静态断言

---

## 第三组：类型安全不足

### 不足证据

`Select-String` 实测统计：
- server src：**22 处** `any` 强转（`: any` / `as any` / `<any>` / `any[]`）
- client src：**0 处**

tsconfig 两边都 `strict: true, noUnusedLocals: true`，但 server 侧有 22 处 any 强转绕过类型检查。client 侧 0 处——前端类型安全优于后端。

**影响**：any 强转绕过类型检查，可能隐藏类型错误，降低运行时安全性。

### 优化适配增强完善方案

1. **server 侧 22 处 any 强转清零**：逐处审查，用具体类型替代 `any`。优先处理 `as any`（最危险，完全绕过类型检查）。30 天内清零
2. **tsconfig 增加 `noImplicitAny` 显式声明**（虽 strict:true 已含，但显式声明强化意图）
3. **lint 规则**：在 eslint 配置增加 `@typescript-eslint/no-explicit-any: error`，将 any 强转从 warning 提升为 error，CI 拦截
4. **client 侧保持**：0 any 强转，作为后端标杆

---

## 第四组：测试覆盖缺口

### 不足证据

实测 `tests/` 目录扫描，3 个服务无测试文件：

| 服务目录 | 测试文件数 |
|---------|-----------|
| `src/services/artifacts` | 0 |
| `src/services/fullstack-adapt` | 0 |
| `src/services/tx` | 0 |

server 共 79 个测试文件，但这 3 个服务无覆盖。

**影响**：3 个服务变更无安全网，回归风险高。

### 优化适配增强完善方案

1. **补全 3 个服务的测试**：
   - `src/services/artifacts`：补 `tests/services/artifacts.test.ts`，覆盖核心方法
   - `src/services/fullstack-adapt`：补 `tests/services/fullstack-adapt.test.ts`（注意 fullstack-adversary.service.ts 319 行超 300 行，测试也需 ≤300 行）
   - `src/services/tx`：补 `tests/services/tx.test.ts`
2. **测试覆盖门禁**：`check:coverage-floor` 脚本增加"服务级覆盖检测"——每个 `src/services/*` 目录至少 1 个测试文件，否则 FAIL
3. **覆盖率阈值**：`test:coverage` 增加服务级覆盖率报告，新服务必须 ≥80% line coverage

---

## 第五组：架构耦合与 CI 缺失

### 不足证据

**runtime.ts 上帝对象**（实测）：
- import 行数：**79**
- new 实例化次数：**50**
- 文件行数：449（超 300 行上限）
- `createRuntime()` 装配所有服务/控制器/管理器/仓库

**CI 配置缺失**（实测）：
- 无 `.github/workflows/*.yml`
- 无 `.gitlab-ci.yml`、`azure-pipelines.yml`、`Jenkinsfile`
- 无 CI 配置文件

**影响**：
- runtime.ts 上帝对象：单点故障风险，所有服务耦合在一个函数里，变更影响面难以评估
- CI 缺失：无自动化验证闸门，`test:acceptance` 只在本地跑，无强制门禁

### 优化适配增强完善方案

1. **runtime.ts 拆分**：将 `createRuntime()` 按领域拆分为多个装配函数：
   - `createAgentRuntime()`（agent 相关服务）
   - `createRsiRuntime()`（RSI 相关服务）
   - `createGovernanceRuntime()`（治理/契约/预算服务）
   - `createInfraRuntime()`（DB/仓库/基础设施）
   - 每个装配函数 ≤300 行，runtime.ts 主函数编排调用
2. **CI 配置补全**：添加 `.github/workflows/ci.yml`，包含：
   - `npm run typecheck`
   - `npm run test:acceptance`（含 typecheck + test + check:file-size 等）
   - `npm run check:coverage`
   - PR 合并前必须全绿
3. **依赖注入优化**：runtime.ts 的 50 个 new 实例化改为工厂模式或依赖注入容器，降低耦合

---

## 已验证无问题的维度（排除项）

| 维度 | 实测结果 | 判定 |
|------|---------|------|
| 安全（密钥硬编码） | 0 处 | 无问题 ✓ |
| 错误处理（空 catch） | 0 处 | 无问题 ✓ |
| 前端 API 层 any/硬编码 | 0 处 | 无问题 ✓ |
| tsconfig 严格模式 | server + client 都 strict + noUnusedLocals | 无问题 ✓ |
| client 测试 | 26 files / 220 passed | 无问题 ✓ |
| client build | 正常 | 无问题 ✓ |
| 沙箱环境 | rootConfigured + writable | 无问题 ✓ |

---

## 数据口径

- 行数棘轮：`node scripts/check-file-size.mjs` 实测（766 文件扫描）
- 组件行数：`Get-Content | Measure-Object -Line` 实测
- any 强转：`Select-String` 正则统计
- 测试覆盖：`Get-ChildItem tests\ -Recurse` 统计
- 文档同步：grep 手册 + 读 app.ts/runtime.ts 实测对比
- runtime 耦合：`Select-String` import/new 计数
- CI 配置：`Get-ChildItem` 扫描 .github/workflows 等
- tsconfig：读 tsconfig.json 实测