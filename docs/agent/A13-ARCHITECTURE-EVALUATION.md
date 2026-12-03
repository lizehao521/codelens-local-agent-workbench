# A-13 架构候选评估（2026-12-03）

> 状态：**评估完成，未落地**。候选文件仍是 staging 态：
> - `server/candidates/a13-orchestration.candidate.ts`
> - `server/candidates/a13-resource-memory.candidate.ts`
>
> 红线：纯新增候选，不改 `src/`、不改 `tests/`、不 promote 到 CI。落地必须由产品/架构决策触发。

## 1. 候选范围

### A-13 编排（orchestration）
- 谱系层：`Thread` / `Turn` / `Item`，记录会话分叉、轮次状态（running / interrupted / done / aborted）与流式条目（tool_call / tool_result / thought / message / approval / file_change）。
- 编排层：`react` / `plan_and_execute` / `dag` 三种模式；依赖单向向下：谱系层 → 治理层（GovernancePort）→ 编排层 → 执行端口（StepPort）。
- 目标：把当前单链 `agent-loop` 的隐式状态变成可审计、可恢复、可并行的显式谱系。

### A-13 资源/记忆（resource-memory）
- 资源装配：`system` / `agents` / `skill` / `exemplar` 四类资源，带 token 计量、来源 ID、被裁剪资源显式记录。
- 记忆治理：`procedural` / `semantic` / `episodic` 三层；写入闸（WriteGateVerdict）、冲突消解（keep-existing / replace / merge）、检索预算（RetrievalBudget）。
- 目标：把当前 `context-manager` 的压缩 + `policy` 的 lessons 注入，扩展成「资源装配 + 分层记忆 + 预算裁剪」的统一面。

## 2. 当前系统缺什么

- `agent-loop.service.ts` 已是单链主循环，`Thread/Turn/Item` 没有显式持久化；恢复依赖 `resumeFromCallId` 与消息表，缺谱系视图。
- `context-manager` 只有 L1 外置、L2 九段摘要、L3 最近 6 轮；没有「保留预算 / 冲突消解」的统一策略。
- `policy` 的 lessons 是单层列表；没有 procedural/semantic/episodic 分层。
- `memory/retention-policy.ts`（2026-12-03 新增）已提供保留预算与冲突消解纯函数，但尚未接入 ContextManager / 写入闸。

## 3. 落地方案对比

| 方案 | 范围 | 风险 | 成本 | 回滚 | 结论 |
|---|---|---|---|---|---|
| A. 立即全量落地 | Thread/Turn/Item + 三种编排 + 资源/记忆治理 | 高：改主循环与恢复语义 | 大 | 难（跨表、跨运行时） | 不建议 |
| B. 分阶段落地：先资源/记忆策略，再编排谱系 | 先接 `retention-policy` 到 ContextManager，再评估 Thread/Turn | 中：先改上下文行为，需新判据 | 中 | 中（可按特性开关） | **建议** |
| C. 保持候选，仅文档化 | 不改运行时 | 低 | 小 | 不需 | 当前安全默认 |

## 4. 推荐：B，但必须先有产品决策

落地前置条件（缺一不可）：
1. 产品确认「长期记忆保留/冲突」的语义：哪些 tier、信任阈值、pinned 规则、跨会话继承边界。
2. 产品确认「编排模式」的目标：是否真要 plan_and_execute / dag，还是只需 Thread/Turn 审计视图。
3. 新能力必须有判据：`retention-policy` 已 10/10；编排需新增谱系/恢复/并发判据。
4. 运行时开关与回滚：默认关闭，按会话/环境开启；失败回退到现有单链。

## 5. 验收清单（未来落地用）

- [ ] `retention-policy` 接入 ContextManager，默认关闭；关闭时现有压缩行为逐字节不变。
- [ ] `Thread/Turn/Item` 持久化表 + 迁移 + 只读 API；不改变现有 `agent_runs` 语义。
- [ ] 编排模式有开关；`react` 默认路径与当前 `agent-loop` 行为等价。
- [ ] 端到端判据：会话分叉、恢复、并发、记忆冲突、预算裁剪各至少 1 条红→绿。
- [ ] 失败回滚：任一阶段失败不污染现有消息/策略/运行表。

## 6. 结论

A-13 是架构级改造，当前**不落地**是安全默认。本轮只完成候选评估与文档化；落地需产品/架构决策后单独立项，按方案 B 分阶段推进。