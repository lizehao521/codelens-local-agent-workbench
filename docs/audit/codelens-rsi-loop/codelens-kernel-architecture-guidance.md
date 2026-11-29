# CodeLens 内核架构优化扩展指导方案（联网资料驱动）

> 面向 A/B 双开 Rsi/π 自迭代实例。督导基于 2026-11-29 联网检索的行业资料 + 对当前内核源码的逐文件核对，给出「现状能力矩阵 → 缺口 → 可执行扩展任务」。
> 代号：**A-12（内核架构优化扩展轮）**。红线不变：tests/ 不改、判据先放 `server/candidates/`、promote 需单独授权、账本/tasks.json/CI 尺度不改。

---

## 一、联网资料要点（指导依据）

| 来源 | 核心结论 | 对内核的启示 |
|---|---|---|
| [自进化学习八层论](https://xiaopingfeng.com/deepdive/self-evolving-learning-taxonomy/) | 自进化重心从 L1（权重）转向 L2/L3/L4（**外置状态**：记忆/技能/工作流）；手里只有闭源 API 时 L3 技能层 ROI 最高 | CodeLens 的 π 策略/lesson 就是 L3 外置技能层，是正确赛道，应重点加固 |
| 同上 · **SkillOpt** | 一次编辑**只有在严格提升留出验证集分数时才被接受**，把自我改进变成有护栏的单调爬山 | 当前 `applyFromJudge` 只要 fail 就加经验/调阈值，**无单调接受护栏** —— 首要缺口 |
| 同上 · 风险章 | **Misevolution（误进化）**：无外部攻击下自发漂移；**Zombie Agents**：一次性恶意输入在自进化循环里自我复制 | π 自更新必须防「坏经验注入后持续自我强化」 |
| 同上 · 护栏结论 | 「先装护栏再开自进化：**留出验证集 + 单调接受准则 + 可回滚快照**，是把自我改进和自我毁灭分开的那条线」 | 三项护栏应作为 A-12 的验收尺 |
| [Harness 六层架构](http://www.qwbw.cn/news/183307) | 分层加载上下文投入产出比最高；工具最小权限、返回可控；Loop 需可验证停止条件 + 资源上限 + 可追溯日志 | 内核已覆盖大部分；差距在「停止条件可验证性」与「π 编辑护栏」 |
| [生产级 Agent 架构](http://www.lpqz.cn/news/5672) | 执行引擎需异步/重试/超时；反馈循环需结果评估+自我修正+自动回滚 | 反馈环的自我修正要加「单调接受」而非无条件接受 |
| [Agent 架构落地](https://leokang28.github.io/blog/13-ai-agent-architecture) | Agent Loop 是核心状态机；Compactor + Persistence（事件溯源/WAL 哲学） | 内核的 SQLite WAL + trace span + 锚点压缩已对齐此设计 |
| [RSI 综述](https://www.cnblogs.com/sddai/p/22302741) | DGM 自改代码需「沙箱 + 严格监管」；Agent-as-a-Judge 的评估器自身需被校准；held-out gate 防退化（RSEA 2026） | π 自更新的 judge 输出应作为「候选编辑」经 held-out 校验后才采纳 |
| [Awesome RSI](https://github.com/es4er/awesome-rsi) | 联合改进（skill ↔ policy 共演化）、Speculative RSI（内循环提前提候选、完整验证后采纳） | 可采用「候选 π' → 验证 → 采纳」的两阶段提交 |

**一句话指导**：行业共识是**「外置状态自进化 + 单调护栏 + 可回滚」**。CodeLens 内核其余部分已达生产级，唯一系统性缺口在 **π 策略自更新的接受准则**——把「判定 fail 即无条件改 π」升级为「生成候选 π' → 留出集验证 → 仅严格变好才采纳 → 留可回滚快照」。

---

## 二、当前内核能力矩阵（源码核对结论）

| Harness 层 | 已具备能力 | 关键实现 | 评价 |
|---|---|---|---|
| 上下文层 | 三层压缩（工具结果外置/九段摘要/尾部保留）、锚点式增量压缩、保真校验 fail-closed、动态窗口统一解析 | `context-manager.service.ts`、`fidelity-checker.ts`、`token-estimator.ts` | ✅ 生产级，含双系统消息规避等细节 |
| 工具与执行层 | 双通道（native/ReAct）、TurnIR 中间表示、调用解析、审批去重、熔断、路径 jail、SSRF 五重校验、exec 白名单+两步确认 | `channel-router`、`turn-ir`、`call-resolver`、`tool-call-normalizer`、`path-jail`、`ssrf-guard`、`sys-exec.policy` | ✅ 生产级，A-9 _probe 21/21 + 19/19 坐实 |
| 执行编排层 | ReAct 主循环、四道预算（迭代/工具/token/墙钟）、收敛/循环检测、resume、abort、降级切换 | `agent-loop.service.ts`、`loop-budget.ts`、`convergence-detector.ts`、`run-resume.service.ts` | ✅ 稳健；executionMode=plan/goal 为提示词级，非真 DAG（可接受，非缺陷） |
| 反馈与自进化层 | Judge 多维判据、effective 比值防假进步、π 经验沉淀、RSI 跨代四态对账、归因回灌 π'、受控发布 | `judge/*`、`update.service.ts`、`rsi-bridge.service.ts`、`rsi-attributor.ts`、`controlled-release.ts` | ⚠️ **缺单调接受护栏**（见下） |
| 持久化层 | SQLite WAL、RunState、trace span、checkpoint、shadow audit | `repositories/*`、`trace.repository.ts` | ✅ 事件溯源哲学对齐 |

---

## 三、A-12 扩展任务（交给双开，督导裁决）

### 主任务 A-12.1（P0，必做）：π 自更新的单调接受护栏（SkillOpt 式）

**缺口实证**（督导已定位，非猜测）：
- `update.service.ts::applyFromJudge()`：只要有 `status==='fail'` 的判据，就 `addLessons` + `rateThresholdDelta` 调阈值，然后 `applyUpdate()` —— **无条件接受**，无「先验证候选是否真的更好」。
- `applyUpdate()` 直接产新 policy 版本并写 `policy_versions`。
- 结果：一次误判 fail（或恶意构造的 fail 证据）会永久污染 π，且 Zombie-Agent 式循环下会自我强化。

**要求双开各自提出候选实现**（放 `server/candidates/`，命名 `a121-*.candidate.ts`），核心语义：
1. **候选两阶段提交**：`applyFromJudge` 产出的编辑不直接进 π，先生成 `candidate π'`（带唯一 id、基于当前 version、记录触发 judge runId + 证据 digest）。
2. **留出集验证**：提供纯函数 `acceptCandidate(base, candidate, heldoutScores)`，只有当候选在留出判据上**严格变好**（`score > base.score`，且无关键判据回归）才返回 `accept`；否则 `reject` 并给原因。留出输入由调用方注入（不自主造分），保证可测。
3. **可回滚快照**：采纳前记录 base policy version 到回滚点；提供 `rollback(candidateId)` 的纯逻辑（恢复到 base version）。
4. **fail-closed**：无法判定（留出集缺、分数非法、digest 不匹配）时 **拒绝采纳**，不放行。
5. **零副作用**：候选实现为纯函数/纯数据结构，不写 DB、不改现有 `applyFromJudge` 调用点（红线：不破坏现有闭环），仅作为「可被采纳的护栏插件」存在。

**约束**：不 import 现有 repo 实现类（避免副作用），可 import 类型；文件带 `// A-12 candidate` 头；附 `describe/it` 风格的判据用例（在 candidates 内，不进 tests/）。

### 子任务 A-12.2（P1，若 A-12.1 通过）：judge→π 的「失败证据去噪」

- 资料指出「伪标签/自我一致性固化错误」。要求提出纯函数：对 fail 判据的证据做稳定性判断（同一 criterion 连续 N 次 fail 才升级为 lesson；单次偶发 fail 只记 observation 不改 π）。
- 同样放 candidates，附判据。

### 记录不实施（写入决策日志，不派单）

- executionMode=plan/goal 目前是提示词级组织方式，未接真 DAG 调度。评估：内核已有 `task-decomposer` 产出 TaskUnit，可后续接 DAG，但改动面大、非当前缺口，**记录为架构演进项**。
- 评估器自身校准（Agent-as-a-Judge 的 meta-judge）：内核已有 judge 多维 + effective 比值，暂不扩展，**记录**。

---

## 四、验收标准（督导红线）

- 候选实现全部在 `server/candidates/`，`tests/` 零改动。
- 督导写真探针：对 `acceptCandidate` 的 accept/reject/fail-closed/rollback 路径逐一实测，不采信模型自报。
- 全量回归：vitest 242 文件基线、CI 判据 21 文件/100 passed、typecheck EXIT=0、棘轮 0 越线。
- 本轮如无够格候选，按惯例记空轮；有够格候选则同步 `repo-push/` 镜像后单独 commit，**judge/plugin 判据不 promote 到 CI（除非用户授权）**。
