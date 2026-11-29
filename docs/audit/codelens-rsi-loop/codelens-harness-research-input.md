# A-13 给 CodeLens 双开的架构输入资料包（联网资料 + 内核现状）

> 用途：注入 A/B 双开对抗派单，作为「整体架构优化与扩展」的资料依据。
> 本轮定位：不是局部补丁，而是**整体架构层的优化与扩展**——引入统一的 Agent Harness 抽象，收敛编排、会话谱系、资源装配、记忆治理。
> 红线不变：`tests/` 不改；产物放 `server/candidates/`；promote 到 CI 需单独授权；账本/tasks.json/CI 尺子不改；不得修改现有 src 文件（本轮为**新增架构模块**，非就地改写）。

---

## 第一部分：联网资料要点（2026-11-29 检索）

### 资料 1｜Agent Harness 完整能力图（JOTO AI 智库，2026-09）

核心论断：**「Agent 决定下一步做什么；Harness 决定这一步在什么上下文、权限、生命周期与持久化规则下发生。」**

Agent 从一次 LLM 调用演进为 Harness 的加层路径：
```
LLM → Q&A(上下文装配) → ReAct(循环) → Tool Calling(结构化动作) → Memory(跨会话) → Harness(会话/权限/沙箱/事件/扩展/并行)
```

Harness 必须回答的六个工程问题：
1. **会话能否恢复**：崩溃/退出后循环从一致状态重新开始。
2. **副作用是否安全**：命令、写文件、网络不能只靠模型"自觉"。
3. **上下文如何压缩**：长任务保留关键事实、释放窗口。
4. **客户端如何连接**：TUI/IDE/Web/SDK 观察同一运行状态。
5. **扩展如何装配**：工具、MCP、Skills、Hooks 需确定的发现与加载机制。
6. **任务如何并行**：子 Agent 需隔离上下文、权限、历史、生命周期。

三个参考实现的架构要点：

| 实现 | 关键机制 | 可借鉴点 |
|---|---|---|
| **Pi（极简）** | Resource Loader 运行前显式装配 SYSTEM.md/AGENTS.md/Skills/Prompt Templates；只暴露 read/write/edit/bash 四工具；Session Manager 用活动分支+Compaction 投影紧 Working Memory | 上下文更少→同模型成本降 2 倍+；但无内置权限边界 |
| **OpenCode（事件驱动）** | 一轮回答拆成 Reasoning/Text/Tool/StepStart/StepFinish/Patch/Compaction 等 Part，Projector 投影进 SQLite；Agent Profile = Prompt+模型+Mode+Permission+步数+生成参数；后台隐藏 Agent（Compaction/Title/Summary） | 结构化状态→Session 可恢复、行为可审计、子 Agent 可隔离 |
| **Codex（安全执行）** | Thread/Turn/Item 三层生命周期（Start/Resume/Fork/Interrupt/Steer）；Thread Manager 控制平面（HashMap<ThreadId,Thread> + 冷启动从 Store 装回）；双层闸门 Approval Policy + Sandbox Policy；StepContext 捕获自洽执行现场；子 Agent = Thread Manager 派生的子 Thread（从父持久化历史 fork） | 可中断/可审计/可恢复/可并行；权限随 fork 继承；Rollout（执行轨迹）与 Memories（稳定事实）两条管线分离 |

记忆三分类与治理：**程序记忆**（技能/流程/SKILL.md）、**语义记忆**（稳定事实/偏好）、**情景记忆**（某次任务发生了什么，来自事件轨迹）。真正的难点是**写入与读取策略**：什么值得保存、何时合并重复事实、如何处理冲突、检索多少条不挤压当前任务、错误记忆如何纠正——因此记忆系统长出提炼/整合/门控/反思流程。

### 资料 2｜企业 Agent 五层架构（Beehive Strategy）

模型层 / 记忆与知识层 / 工具与集成层（MCP 骨干）/ 编排层 / 交互与运行时层。
- 编排层是"决定下一步做什么的大脑"，**集中了大多数架构风险**：可简单推理循环，可多 Agent 监督器。
- 交互与运行时层（流式、会话、护栏、人工审批）应作为**一等公民层**，让安全与体验问题脱离核心逻辑。
- 显式分层的价值：每层独立测试/版本化/扩展；记忆层回归不必重部署编排层。

### 资料 3｜Harness 三层关系（提示词工程 ⊂ 上下文工程 ⊂ Harness 工程）

- 提示词工程管"一次调用"的 messages。
- 上下文工程管"每一步窗口里有什么"：Token 预算分配、何时压缩/压缩谁/保留什么、工具结果裁剪、RAG 召回、记忆写入/注入/按需取、文件状态失效。
- Harness 管"循环、工具、权限、Hook、子 agent、UI、可观测、评测"。

### 资料 4｜自进化八层论（前轮已整理，延续）

自进化重心从 L1（权重）转向 L2/L3/L4（**外置状态**：记忆/技能/工作流）。护栏三件套：**留出验证集 + 单调接受 + 可回滚快照**；防 Misevolution（误进化）与 Zombie Agents（恶意输入自我复制）。

---

## 第二部分：CodeLens 内核现状（督导逐文件核对，非猜测）

### 能力矩阵

| 层 | 已具备 | 关键实现 | 架构级缺口 |
|---|---|---|---|
| 上下文 | 三层压缩、锚点增量、保真 fail-closed、动态窗口 | `context-manager.service.ts`、`fidelity-checker.ts`、`token-estimator.ts` | ✅ 生产级 |
| 工具与执行 | 双通道 native/ReAct、TurnIR、调用解析、审批去重、路径 jail、SSRF 五重、exec 白名单 | `channel-router`、`turn-ir`、`call-resolver`、`path-jail`、`ssrf-guard` | ✅ 生产级 |
| 编排 | ReAct 主循环、四道预算、收敛/循环检测、resume/abort、降级切换 | `agent-loop.service.ts`、`loop-budget.ts`、`convergence-detector.ts` | ⚠️ `executionMode` **仅 plan/goal 提示词级**，无真正多编排模式、无 Thread/Turn/Item 谱系、无子 Agent 隔离 |
| 反馈/自进化 | Judge 多维判据、π 经验沉淀、RSI 跨代对账、归因回灌 | `judge/*`、`update.service.ts`、`rsi-bridge.service.ts` | ⚠️ π 单调护栏已产出候选（A-12，`a121-monotonic-accept.candidate.ts`） |
| 会话/持久化 | SQLite WAL、RunState、trace span、checkpoint | `run-state.service.ts`、`trace.service.ts`、`repositories/*` | ⚠️ RunState 是**扁平事件记录**（stage/tool/approval/fileChange/error/cost/budget），无 Thread→Turn→Item 谱系、无 fork/steer |
| 资源装配 | 项目指令、系统提示、exemplar 注入分散 | `project-instructions.ts`、`system-prompt.ts`、`exemplar-injection.ts` | ⚠️ 无统一 **Resource Loader** 发现/解析/装配协议 |

### 已核对的关键代码片段（供双开准确扩展）

1. `services/agent/execution-mode.ts`：`EXECUTION_MODES = ['plan','goal']`，`buildExecutionModeSection(mode)` 只返回提示词文本——**无状态机、无调度、无 DAG**。
2. `services/agent/run-state.service.ts`：`RunStateService` 提供 `start/stage/tool/approval/fileChange/error/cost/budget/finish/buildReport`——**面向单 run 的扁平追加**，无 Thread/Turn/Item 分层。
3. `services/agent/turn-ir.ts`：`TurnIR` 是**单轮**中间表示（native channel / ReAct channel 共享），非跨轮谱系。
4. 资源装配：`loadProjectInstructions(sandboxRoot)` 读 AGENTS.md/CLAUDE.md（上限 8000 字符）；`selectExemplars(records,budget)` 做 exemplar 预算选择；`buildSystemPrompt(...)` 拼装——三者**各自独立，无统一装配管线**。

---

## 第三部分：本轮整体架构优化与扩展目标（A-13）

**不是局部改一个函数，而是新增一个统一的 Agent Harness 架构层**（放 `server/candidates/`，命名 `a13-*.candidate.ts`），把散落能力收敛为可扩展的整体。双开分工（对抗视角）：

### A 侧主题：会话谱系与编排架构（Orchestration & Session Lineage）
- 设计 `Thread/Turn/Item` 三层谱系抽象 + Thread Manager 控制平面（start/resume/fork/interrupt/steer 语义，权限随 fork 继承）。
- 设计**多编排模式**状态机：ReAct（现有）/ Plan-and-Execute（先分解后逐步执行带验证）/ DAG（依赖并行子任务）统一接口，可与现有 TurnIR 对接。
- 输出：类型定义 + 纯逻辑控制平面（不碰 DB/不碰 agent-loop 现有调用点）+ 与现有内核的集成契约说明。

### B 侧主题：资源装配与记忆治理架构（Resource Loading & Memory Governance）
- 设计统一 **Resource Loader**：发现/解析/装配 SYSTEM.md/AGENTS.md/Skills/Exemplars，带确定性顺序与预算，替换散落装配。
- 设计**三层记忆治理**（程序/语义/情景）：写入门控（什么值得存）、提炼/冲突消解、按需检索预算（不挤压当前任务）、错误纠正通道。
- 输出：类型定义 + 纯逻辑管线 + 与现有 context-manager/exemplar-injection 的集成契约说明。

### 对抗要求（双方互审）
- A 攻 B：资源装配/记忆治理是否存在 fail-open、与现有内核冲突、不可落地、预算失控、记忆污染自我强化。
- B 攻 A：编排/会话谱系是否存在 fork 权限泄漏、状态不一致、循环不可终止、DAG 死锁、与 TurnIR 不兼容。

### 验收标准
- 架构模块全部新增在 `server/candidates/`，`tests/` 零改动，`src/` 零改动。
- 督导写真探针：对双方产出的核心纯逻辑逐一实测（谱系 fork 权限继承、编排模式终止、资源装配预算、记忆门控冲突消解），不采信自报。
- 全量回归：vitest 242 文件基线、CI 判据 21/100、typecheck EXIT=0。
- 够格则同步 repo-push 提交推送；不 promote 到 CI（除非单独授权）。
