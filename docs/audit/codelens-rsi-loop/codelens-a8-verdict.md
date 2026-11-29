# A-8 轮裁决报告 · L4 DataLayer 剩余 repositories（第二轮起点）

**日期**：2026-11-29
**触发**：用户「继续开新轮次，按架构层次推进」——四层首轮收官后，自底向上第二轮从 L4 未展开模块开始
**范围**：L4 DataLayer 首轮未审的 15 个 repositories（memory 6 + 治理/元数据 9）
**模式**：A/B 双开零工具派单；A 审 memory repositories，B 审治理/元数据 repositories；督导写真探针 + 追调用方裁决

---

## 总览

| 实例 | findings | 误报驳回 | 降级观察 | 够格真 bug |
|---|---|---|---|---|
| A（memory repos） | 6 | 4（A-1/A-2/A-3/A-4） | 2（A-5/A-6） | **0** |
| B（治理 repos） | 6 | 3（B-2/B-4/B-5） | 3（B-1/B-3/B-6） | **0** |

**结论：本轮零真 bug，零代码改动（空轮，无推送）。** L4 剩余 repositories 质量与首轮一致。

---

## 派单波折（如实记录）

- 首派 A/B：A 把所有 token 耗在 reasoning（completionTokens=10096，DELTA 为空被截断），B JSON 截断在中间。
- 按 D-21 流程固化：任务书追加强硬输出纪律（最多 6 条 finding、evidence≤60 字、少 reasoning、严格 id 前缀），maxTokens 6000→8000。
- v2 重派：B 成功；A 撞上游 502（integrate.api.nvidia.com 临时故障）。
- v3 重派 A：成功（finishReason=stop）。两实例最终均产出完整 JSON（toolCalls=0）。

---

## 督导独立探针（不采信自报）

写真探针用真实 `createDb` + `SCHEMA_SQL` + `applyMigrations` 验证既有防线，**6/6 全绿**：
1. approval.write-once：二次 decide 抛 `APPROVAL_ALREADY_DECIDED` ✅
2. schema 触发器 `trg_approvals_decision_once` 阻止改已决 decision ✅
3. message.insertAt 降序重排在事务内，无唯一键冲突 ✅
4. insertAt seq 连续 1,2,3，anchor 落在 seq=1 ✅
5. provider-model.replaceSnapshot 事务，失败不留空表 ✅
6. （编译 setup 修正后）全部 6 项 PASS

> 探针中途 3 次 FAIL 均为**测试构造错误**（Db 导出名、FK 关联行、列名/字段名），非代码缺陷——修正 fixture 后全绿。这正是督导"不把测试构造错误当 bug"的纪律体现。

---

## A 实例逐条裁决（memory repositories）

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| A-1 | P1 | message insert 并发 UNIQUE 冲突 | **驳回** | `SELECT MAX(seq)+1` 与 INSERT 同步紧邻无 await；agent-loop 单进程串行 insert（user→channel→assistant 分处不同 await 序列），不可交错（同 D-07 纪律） |
| A-2 | P1 | markRunning/markFinished 缺 CAS | **驳回** | repositories 方法全同步无 await，单进程不可交错；markFinished 的 get→update TOCTOU 需多进程才可达 |
| A-3 | P1 | session.list 分页无上界 | **驳回** | `SessionListQuerySchema.limit` 有 `.max(100)`，controller 用 safeParse——上游已 clamp，A 未追到 validator |
| A-4 | P1 | expireStale 未强制调用，过期挑战可误决 | **驳回** | approval.service.ts:232/311 决策前检查 `Date.now() > row.expires_at` 抛 APPROVAL_EXPIRED——上层有过期校验，expireStale 只是定时清理 |
| A-5 | P2 | deleteAfter 读删非原子 | **观察** | resume 路径并发新消息插入才触发，单进程同步不可达；低概率 |
| A-6 | P2 | update 按 call_id 非唯一键 | **观察** | A 自标 fp=True；同一 session 重复 call_id 罕见，属设计契约 |

## B 实例逐条裁决（治理/元数据 repositories）

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| B-1 | P1 | insertVerdicts 无事务 | **观察** | 深判路径 judge.service.ts:753 在 `db.transaction` 内（A-4.3 已确认）；主 judge 路径 351 无事务但 verdict 是派生数据可重算，A-4.3 已裁决为既存设计，非新 bug |
| B-2 | P1 | plan 并发多个 active | **驳回** | `plan.service.create` 初始状态恒为 `draft`（客户端不可指定 status），getActiveBySession 找 approved/running——新建路径不可达；需经受控 approve 才变 active |
| B-3 | P1 | policy 版本竞态 | **观察** | `getCurrent()+1` 非原子属实，但需两策略更新任务并发；RSI 调度串行则不可达，单进程同步不可触发 |
| B-4 | P2 | recent(limit) 无上界 | **驳回** | 唯一调用方 providers.controller.ts:74 硬编码 `recentLogs(10)`——无外部可控 limit，B 未追调用方 |
| B-5 | P2 | span_count 与 span 写入不一致 | **驳回** | trace.service.ts:212 调用方在 `this.db.transaction(...)` 内——B 说"无事务"是没追到调用方 |
| B-6 | P2 | policy_json 反序列化无 try-catch | **观察** | 需手工/迁移写非法 JSON 才可达，低概率健壮性；policy 表由受控 insertVersion 写入合法 JSON |

---

## 红线核对

- tests/ 红线：零改动
- 账本 / tasks.json / CI 尺子：零改动
- 判据内容：零改动
- 代码改动：**无（空轮）**

## 验收

- 督导探针：6/6 PASS
- 全量 vitest：沿用 A-7 基线（242 文件 / 2424 passed，1 skipped）
- CI 判据通道：沿用 A-7 基线（21 文件 / 100 tests）
- 推送：**无（空轮，与 A-4.1/A-5 惯例一致）**

## 结论

L4 DataLayer 15 个剩余 repositories 审计完成，12 条 finding 全部驳回或降级观察，**零够格真 bug**。第二轮 L4 收官。下一层按架构自底向上应为 **L3 Agent 编排层第二轮**（首轮审过 5 部分，第二轮可攻其未展开的 BuiltinTool × N / McpToolAdapter 等）。
