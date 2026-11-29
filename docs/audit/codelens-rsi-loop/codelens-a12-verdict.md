# A-12 内核架构优化扩展轮 · 对抗裁决报告

> 日期：2026-11-29 ｜ 代号 A-12 ｜ 模式：联网资料驱动 + 双开对抗（A↔B 互相红队）+ 督导仲裁
> 用户指令：「让双开 codelens 优化扩展内核整体架构，需要联网搜索资料指导」→「还是让 codelens 双开自己 Rsi/π 编写」→「你搜集资料，它俩双开对抗模式进行，跟之前一样」

## 一、这轮做了什么（与之前审计轮不同）

前几轮（A-9~A-11）是「双开找 bug → 督导驳回/降级」的**找缺陷闭环**，零真 bug。**本轮是架构扩展**：不找 bug，而是按行业资料给内核补一个缺失的能力——**π 自更新的单调接受护栏**。

流程：
1. **督导联网搜资料**（8 篇：自进化八层论、SkillOpt、RSI 综述、Harness 六层、生产级 Agent 架构等），产出 `codelens-kernel-architecture-guidance.md`。
2. **源码核对现状**：内核的上下文三层压缩、双通道 TurnIR、四道预算、收敛/熔断、RSI 跨代对账都已生产级；**唯一系统性缺口** = `update.service.ts::applyFromJudge()` 只要判据 fail 就无条件加经验/调阈值，无「先验证候选是否更好」——正是资料警告的 **Misevolution（误进化）**。
3. **双开各自实现**：A/B 分别产出护栏代码草案（零工具 JSON，含 accept/rollback/规则）。
4. **对抗模式**：A 攻 B 的实现、B 攻 A 的实现，各自找 fail-open/绕过路径。
5. **督导仲裁**：写真探针把对抗发现全部实测，综合双方补丁成终版。

## 二、内核能力矩阵（源码核对结论）

| Harness 层 | 已具备 | 评价 |
|---|---|---|
| 上下文层 | 三层压缩、锚点增量、保真校验 fail-closed、动态窗口统一 | ✅ 生产级 |
| 工具与执行层 | 双通道、TurnIR、调用解析、审批去重、熔断、path-jail、SSRF 五重、exec 白名单 | ✅ 生产级 |
| 执行编排层 | ReAct 主循环、四道预算、收敛/循环检测、resume、abort、降级切换 | ✅ 稳健 |
| 反馈与自进化层 | Judge 多维判据、effective 比值防假进步、π 沉淀、RSI 四态对账、归因回灌、受控发布 | ⚠️ **缺单调接受护栏** → 本轮补齐 |
| 持久化层 | SQLite WAL、RunState、trace span、checkpoint、shadow audit | ✅ 事件溯源对齐 |

## 三、对抗结果（本轮核心价值）

对抗**不是走过场**——A/B 各自攻破了对方的 P0：

| 攻方→守方 | 真 finding（探针坐实） | 性质 |
|---|---|---|
| A→B | DUEL-A-1 criticalCriteria 空集放行 | P0 fail-open |
| A→B | DUEL-A-2 critical 判据声明但 heldout 缺键静默跳过 | P1 fail-open |
| A→B | DUEL-A-4 baseVersion 不校验，回滚指向伪造版本 | P2 |
| B→A | DUEL-B-1 关键判据完全缺失时仍 accept | P0 fail-open |
| B→A | DUEL-B-2 evidenceDigest 完全不校验，证据篡改可绕过 | P0 |
| B→A | DUEL-B-3 baseVersion 漂移未校验，过期基线被接受 | P0 |
| B→A | DUEL-B-4 NO_OP 候选未拦截 | P1 |

**关键洞察**：两份单独实现**缺口互补**——A 实现了 digest/NO_OP/baseVersion 校验（B 缺），B 实现了 critical 空集/缺键防护（A 缺）。这正是双开对抗的意义：单实例自报「设计完成」都遗漏了对方一眼看穿的 P0。

被对抗方自标 fp=true 的观察项（容差不对称、EPS 文档不一致、存根评估器透传）经督导确认非可达缺陷或未实现产物，不采纳为补丁。

## 四、督导仲裁终版（吸收全部真 finding）

产物：`server/candidates/a121-monotonic-accept.candidate.ts`（166 行，已推送）

核心接口：
- `buildCandidate()` — 候选两阶段提交，产不可变 π' 快照
- `acceptCandidate()` — 单调接受判定，7 重 fail-closed
- `rollbackPlan()` — 回滚到 baseVersion 的纯计划

终版相对双方原稿的修补：
1. criticalCriteria 空集 → reject（补 DUEL-A-1）
2. critical 声明但 heldout 缺键 → reject（补 DUEL-A-2 / DUEL-B-1）
3. baseVersion === basePolicy.version 乐观锁（补 DUEL-B-3 / DUEL-A-4）
4. NO_OP → reject（补 DUEL-B-4）
5. digest 传入必校验（补 DUEL-B-2）
6. 键集一致 + [0,1] 范围 + NaN/Infinity 拦截（双方确认正确，原样保留）

**写真探针 14/14 全绿**：正常路径 accept + 上述所有对抗攻击路径 reject + rollback 指向正确。

## 五、验收与红线

| 项 | 结果 |
|---|---|
| 全量 vitest | 242 文件 / 2424 passed / 1 skipped（与基线一致） |
| CI 判据通道 | 21 文件 / 100 passed（**未 promote**，符合红线） |
| typecheck | EXIT=0 |
| 红线 | src/ 零改动、tests/ 零改动、CI 配置零改动、账本/tasks.json 零改动 |
| 候选位置 | 仅 `server/candidates/`，未进 CI include 列表 |

## 六、决策与遗留

- **候选未 promote 到 CI**：按红线需单独授权；本轮只落库留痕（`d11f813`），不接入主闭环。
- **集成待办**：`applyFromJudge()` 改两阶段提交需改调用点（超出本轮候选边界），记录为后续架构演进项。
- **留出集数据管线**：acceptCandidate 的 heldout 由调用方注入，真实离线评估器未接；记录为落地前置。
- **executionMode=plan/goal 仍是提示词级**（非真 DAG 调度）：记录为架构演进项，非缺陷。

## 七、提交

`d11f813` feat(audit-a12): 内核架构扩展候选——π 自更新单调接受护栏（双开对抗产出）
