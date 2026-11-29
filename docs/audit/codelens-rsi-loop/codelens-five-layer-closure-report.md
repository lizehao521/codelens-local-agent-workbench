# CodeLens 五层闭环重组 · 完整交付报告

> 2026-11-29｜用户指令：「四个方向全做，先拆分任务再重组任务，跟架构分层差不多」
> 四个方向 = ①增强推演工作台 ②启动 A-15 双开对抗 ③恢复 Git 仓库 ④全面复验基线
> 重组为自底向上五层闭环 L0→L1→L2→L3→L4，逐层写真验收。**全部完成。**

---

## 总览

| 层 | 任务 | 对应方向 | 核心交付 | 验收 |
|---|---|---|---|---|
| **L0 基线可信** | #70 | ③④ | 全量复验 + Git 真相源核验 | vitest 242/2424/1skip · CI 22/117 · typecheck EXIT=0 · 镜像 src 一致 · 红线零改动 |
| **L1 数据基础** | #71 | ①底座 | 3 张新表 + 溯源字段 + 幂等迁移 | seed 22轮/39findings · typecheck EXIT=0 · 口径不变 |
| **L2 编排能力** | #72 | ①执行面 | 10 个可操作 API + OpsConsole 视图 | 写真 18/18 · 端点全绿 · 前端 build 成功 · 浏览器渲染无错 |
| **L3 对抗进化** | #73 | ② | A-15 预算守卫候选 + 裁决 | 写真 46/46 · 修 1 真 bug · 候选落 candidates/ · 双开缺席如实记录 |
| **L4 重组集成** | #74 | 重组 | 数据入库 + 决策日志 + 推送 | 前后端 typecheck EXIT=0 · API 全链路 · 推送 `3a4f338→a109364` |

---

## L0 · 基线可信层（方向③④）

**全面复验**（固化 Node v22.23.5 + GOROOT=/opt/go1.25 环境）：
- 全量 vitest：242 文件 / 2424 passed / 1 skipped
- CI 判据：22 文件 / 117 passed
- typecheck：EXIT=0

**Git 真相源核验**：
- 修正了一个前置误判：工作区主仓不带 `.git` 是**既定设计**（D-26/D-29/D-38），真相源是 `repo-push` 镜像，非故障。
- 镜像最新 commit `3a4f338`，工作树干净，remote=`git@github.com:lizehao521/codelens-local-agent-workbench.git`。
- 工作区与镜像 `src/` 完全一致（diff 空）。
- 差异项均确认为 D-38 记录的历史遗留（`convergence-detector.test.ts` π 标记、`a14-decision-audit.candidate.ts` 多一行 `message`），非本轮引入。
- **结论**：Git 链路健康，无需"恢复"，只需核验。

**红线**：tests/、账本、tasks.json、CI 判据尺子本轮零改动。

## L1 · 数据基础层（方向①底座）

工作台从静态 seed 升级为可承载执行记录的模型：
- 新增 3 表：`agent_runs`（派单执行）、`pipeline_events`（流水线事件）、`candidate_modules`（候选三态）。
- `rounds` 加 `source_file` / `candidates` 溯源字段。
- `ensureColumn()` 幂等迁移——老库升级不丢数据。
- seed 写入真实历史：8 对抗派单记录、126 流水线事件、5→6 候选模块。
- 口径不变：21 轮 / 33 findings（A-15 前），写真断言排除全量验收单测。

## L2 · 编排能力层（方向①执行面）

工作台从**展示型 → 可操作型**：

**ops-core.ts**（纯函数，写真可测）：`classifyVerdict` / `parseFindingRow` / `parseVerdict` / `buildTaskBook` / `isSafeTaskFile`。写真 **18/18**：真实 A-14-L verdict 解析出 11 findings（4 真 bug / 1 驳回 / 5 设计确认 / 1 已记录），与报告完全吻合。

**ops-router.ts**（10 端点）：health、agent-runs、pipeline-events、candidates、parse-verdict、import-verdict、build-taskbook、dispatch-preview、candidates/:id/status、reseed。写真验证：
- 危险路径 `../../etc/passwd` 被拒
- 候选回退 `promoted→candidate` 被 409 拒绝（单向棘轮）
- import-verdict 导入 A14-L → rounds 21→22

**OpsConsole 前端视图**：4 面板（裁决解析入库 / 任务书生成 / 候选三态流转 / 派单记录），前端 build 成功，无头 Chromium 截图渲染正常。

**安全红线**：工作台不执行真实派单、不接受 key 注入、不让 key 落库——仅提供可审计操作面。

## L3 · 对抗进化层（方向②）

**A-15 主题**：预算守卫自治（Budget-Guarded Autonomy）——A-14 管"能不能做"，A-15 管"做多少"。联网资料包 `codelens-a15-budget-guard-research.md`，来源：BGA / Microsoft 零信任 AI 防御 / Agent Contracts(arXiv) / LCS-003 / 层级化预算 / World AI Protocol。

**候选**：`server/candidates/a15-budget-guard.candidate.ts`，五层架构（类型→端口→预算内核→熔断→委托预算），核心：
- `preflight()` 调用前分级反应 allow/degrade/pause/terminate + block
- `consume()` 记账不回滚、`remaining()` 本级耗尽不级联
- `velocityBreaker` / `coolDown` / `loopDetector` 熔断
- `attenuateBudget()` 子 cap ≤ 父剩余（委托预算天花板）

**写真裁决 46/46 全绿**，写真实跑抓出并修复 **1 真 bug**：NaN 样本注入 token-velocity 熔断 → 误判闭合绕过（修复为非法样本 fail-closed 跳闸）。对抗视角 11 条：驳回 1 / 设计确认 4 / 已覆盖 2 / 架构边界 1（TOCTOU 属落地演进项）。

**⚠️ 双开缺席（如实记录）**：A/B 实例（8080/8081）进程存活，但派单探活上游 `integrate.api.nvidia.com` 返回 **HTTP 401**（NIM key 失效/过期）。当前会话 KEYFILE 未设、无 key 落盘、实例无服务端 key 池回退。按 D-08 纪律**不伪造 A/B 输出**，督导兜底写真裁决。待用户重新配置有效 NIM key 后可重派真实双开复核。

## L4 · 重组集成层

- 工作台 seed 增 A-15 轮（6 findings / 1 真 bug / 46+11 写真）、D-41 决策、a15-budget 候选。
- 解析器改进：支持纯数字编号的督导自审表（A-15 对抗表），写真确认不破坏 A-14 解析。
- 决策日志追加 D-41（权威记录）。
- 推送：`3a4f338 → a109364`（SSH 通道正常）。
- 四服务健康：8080 / 8081 / 5173 / 5174。
- 最终验收：全量 vitest 242/2424、CI 22/117、主仓 typecheck EXIT=0、工作台前后端 typecheck EXIT=0、前端 build 成功、三视图浏览器渲染无 JS 错误。

---

## 交付物清单

| 文件 | 说明 |
|---|---|
| `/workspace/codelens-five-layer-closure-report.md` | 本报告 |
| `/workspace/codelens-a15-budget-guard-research.md` | A-15 联网资料包 |
| `/workspace/codelens-a15-verdict.md` | A-15 对抗裁决报告 |
| `/workspace/codelens-a15-probe.mts` | A-15 写真探针（46/46） |
| `.../server/candidates/a15-budget-guard.candidate.ts` | A-15 候选内核（已推送镜像） |
| `.../codelens-evolution-workbench/server/src/ops-core.ts` | L2 可操作核心（写真 18/18） |
| `.../codelens-evolution-workbench/server/src/ops-router.ts` | L2 可操作 API（10 端点） |
| `.../codelens-evolution-workbench/client/src/components/OpsConsole.tsx` | 可操作控制台视图 |
| `/workspace/codelens-decisions-log.md` | 决策日志（D-41） |
| `/workspace/screenshots/workbench-final-*.png` | 三视图截图 |

## 红线遵守

- ✅ 未改主仓 tests/、账本、tasks.json、CI 判据尺子
- ✅ A-15 候选落 `server/candidates/`，未 promote / 未接入 src（需单独授权）
- ✅ 写真探针实跑才算数；不采信自报；追调用方
- ✅ 双开缺席如实记录，不伪造

## 待用户决定

1. 是否授权 A-15 候选 promote 到 CI + 接入 src/（gateway 叠加 pre-flight 预算检查 + 装配计量端口）。
2. 是否重新配置有效 NIM key 以恢复真实双开对抗，复核 A-15 候选。
