# A-2 轮 · 分架构全量审计（从基础架构层开始）

> 用户指令：①先把每轮代码/判据推送仓库（算一轮闭环收尾）；②A-2 起按架构分层，从基础架构层开始全量进行。

## 一、推送闭环（已完成）

- 仓库原为 tarball 解压无 `.git`；SSH clone 反复 `early EOF`（10MB pack 太大），改用 `git init` + `fetch --depth 1` 成功。
- 同步本地全部改动到仓库 checkout：14 改动源码 + 1 新增源码(json-repair.ts) + 16 新增判据/spec/probe + 新建 CI 通道配置 + package.json/lock + ci.yml。
- Commit `c47c41b`「feat(audit): D1-D5/E1/E2/A-1 双开自迭代修复 + CI 判据通道」。
- Push 成功（SSH 首次连接 reset，重试成功），`git ls-remote` 确认远程 main HEAD = `c47c41bd97fe05d153df8c6b4a347e51e5e09567`。

## 二、整体架构分层（权威：phase1-architecture.md §3.1）

整体 **4 层**，依赖只向下：

| 层 | 名称 | 分几个部分 |
|---|---|---|
| L1 | 表现层（前端 SPA） | 3：对话区 / 工具时间线 / 设置·工具·MCP 面板 |
| L2 | API 代理层 | 2：routes→controllers→services→repositories 四段 / 中间件链 |
| L3 | Agent 编排层（核心） | 5：AgentLoop / ChannelRouter+双通道 / ToolRegistry / ToolExecutor / ContextManager |
| **L4** | **基础设施层（A-2 起点）** | **3：DataLayer(SQLite) / Provider 适配层 / MCP Client** |

审计顺序：L4 → L3 → L2 → L1（自底向上全量）。

### L4 三部分文件构成
- **DataLayer**：`repositories/*.ts`（db/schema/checkpoint/judge/plan/policy/provider-model/sandbox-grant/sandbox-permission/skill/trace）+ `services/memory/*.repository.ts`（session/message/tool-call/tool-result/approval/provider-capability）
- **Provider 适配层**：`providers/{registry,capabilities,openai-compatible.adapter,tool-call-normalizer,rate-limit}.ts`
- **MCP Client**：`services/mcp/{mcp-manager,mcp-tool-adapter,mcp-config.store}.ts` + `validators/mcp-{command,schema}.ts`（mcp-tool-adapter 已在 E1 审计，避开）

## 三、A-2.1 DataLayer 双开审计

| 实例 | 目标 | 结论 |
|---|---|---|
| A（建设者） | `repositories/db.ts`（SQLite 内核） | 4 条：命名参数错配(high) / statement cache(medium) / savepoint RELEASE(low) / normalize 重复(low) |
| B（红队） | `repositories/checkpoint.repository.ts`（快照回滚仓储） | 5 条：listOldRuns 边界(high) / delete 绕过 pinned(high) / markPruned 非原子(medium) / list NaN(medium) / pin pruned(low) |

### 督导独立探针裁决（写真探针，不采信自报）

| id | 探针实测 | 裁决 |
|---|---|---|
| A21-A-1 命名参数 | 原生 node:sqlite 支持 `:a/@a/$a`；封装 `Object.values` 传对象 → `column index out of range` 抛错。但**全库无命名参数调用方**；接口类型承诺接受对象 | **采纳（API 契约缺陷，当前不可触发）** |
| A21-A-2 statement cache | 纯性能优化，无正确性影响 | 驳回（quality nit） |
| A21-A-3 savepoint RELEASE | 探针实测嵌套事务内层回滚/外层继续/连续嵌套/整体回滚**全部正确**（外层 COMMIT/ROLLBACK 清理）；A 自己也承认 functionally correct | 驳回（已证伪） |
| A21-A-4 normalize 重复 | 微优化 | 驳回（quality nit） |
| A21-B-1 listOldRuns 边界 | NaN/-1 → 全量淘汰旧 run；但**全库无调用方** | 降级 low（API 缺陷，当前不可触发） |
| A21-B-2 delete 绕过 pinned | 探针实测 `delete('p1')` 删掉 pinned=1 快照（changes=1）→ pinned 保护承诺破坏 | **采纳（真数据保护缺陷，medium）** |
| A21-B-3 markPruned 非原子 | 无调用方；部分 pruned 是安全降级 | 驳回 |
| A21-B-4 list NaN | 探针实测 `list(undefined,NaN)` 抛 datatype mismatch；Infinity 正常 clamp | low 观察项（防御性缺失） |
| A21-B-5 pin pruned | 业务语义未定义 | 驳回 |

### 采纳修复 2 条
A21-A-1（db.ts 对象/命名参数支持）、A21-B-2（delete 加 `AND pinned = 0`）。
红基线判据 `candidates/a21-datalayer-contracts.candidate.ts`：3 项中 2 FAIL + 1 回归保护绿。

## 四、修复与闭环

- A 修复轮撞 429（toolCalls=11），但留下**半修复 + 严重回归**：db.ts 把数组参数也改成 `stmt.run(norm)`（未展开），导致 `Unknown named parameter '0'`——所有数组调用全坏（与 A-1 轮同款"修对象参数搞坏数组"模式）。
- **督导裁判兜底**：补全正确修复——数组用 `stmt.run(...norm)` 位置展开、对象用 `stmt.run(norm)` 命名绑定（run/get/all 三处一致）。
- 判据 `candidates/a21-datalayer-contracts.candidate.ts`：**3/3 绿**；typecheck 通过。

- **B 终审受阻**：B 复验连续 4 次撞上游 429（Odlf×2 + kR×2，含 60s 等待窗口），两把 key 均被限流。按裁判裁决以督导独立验证代替 B 终审：判据 3/3 + 探针实测（数组/对象参数均正确、pinned 删不掉、未 pinned 仍可删）+ 全测试 211 文件 + 验收 242 文件 EXIT=0。如实记录 B 缺席原因。
- **全量验收 EXIT=0**：242 文件 passed、套件地板 3/3、行数棘轮 670 文件 0 越线。
- **红线核对**：A-2.1 仅改 2 个源码（db.ts 94→108 行、checkpoint.repository.ts 185 行不变）+ 1 条新判据，`tests/` 零改动。

## 五、基础设施事件与流程质量观察

- 推送阶段：SSH clone 两次 `early EOF`（10MB pack 过大），改 `git init + fetch --depth 1` 成功；push 首次连接 reset，重试成功。
- 审计阶段：A/B 起手多次撞 429/超时（kR 429、B timeout 后借 key）；A 修复轮 429 留下半修复+数组回归，督导兜底补全。
- B 终审阶段：连续 4 次 429，督导裁决代替。
- **重复性观察**：A 在 A-1(L3 正则)、A-2.1(db normalize) 两轮都出现"修对象/嵌套场景时搞坏原有的正常场景（数组/顶层参数）"的回归模式——建议下轮 A 任务书强制要求"改完立刻跑现有相关测试"，把回归拦截前移到 A 自身。

## 六、A-2 进度与后续

- ✅ 推送闭环（commit c47c41b 已上 main）
- ✅ A-2.1 DataLayer 双开审计 + 裁判裁决 + 修复 + 验收（本文件）
- ⬜ A-2.2 Provider 适配层（tool-call-normalizer / openai-compatible.adapter / capabilities / rate-limit）
- ⬜ A-2.3 MCP Client（mcp-manager / config.store / validators；mcp-tool-adapter 已在 E1 审计）
- ⬜ L3 Agent 编排层 → L2 API 代理层 → L1 表现层（自底向上）

> 新判据 `a21-datalayer-contracts.candidate.ts` 暂留 candidates/，未进 CI（按惯例需单独授权）。
> 提醒：两把 key 反复明文出现在对话中且已被限流，建议轮换。
