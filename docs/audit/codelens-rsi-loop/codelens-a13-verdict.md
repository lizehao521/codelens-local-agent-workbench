# A-13 内核整体架构优化扩展轮 — 对抗裁决报告

> 代号 A-13｜2026-11-29｜模式：联网资料指导 + A/B 双开 Rsi/π 自编写 + 对抗互审 + 督导仲裁
> 交付：统一 Agent Harness 分层架构骨架（2 个新增候选模块），commit `1e865b0` 已推送

---

## 一、本轮定位：不是局部补丁，是整体架构扩展

承接 A-12（单点 π 单调护栏），本轮按用户要求升级为**整体架构级**。核心动作：

1. **联网搜资料**：8 篇资料（JOTO AI Harness 完整能力图、Beehive 企业五层、Harness 三层关系、自进化八层论等），整理成给 codelens 读的资料包 `codelens-harness-research-input.md`。
2. **给 codelens 资料 + 让它自己编写代码**：资料包 + 内核现状片段注入任务书，A/B 双开零工具派单，各自**编写一整个架构层模块**（非改一个函数）。
3. **对抗模式**：A 攻 B、B 攻 A，各 8 条 finding（含用户强调的**架构分层专项**）。
4. **督导仲裁**：写真探针实测，不采信自报；甄别误报、修真 bug、强化分层。

## 二、资料依据 → 内核缺口映射

| 行业资料要点 | CodeLens 内核现状 | 本轮扩展目标 |
|---|---|---|
| Harness = "Agent 决定做什么，Harness 决定在什么上下文/权限/生命周期/持久化下做" | 上下-工具-持久化层生产级；编排/会话谱系/资源装配散落 | 新增统一 Harness 分层骨架 |
| Codex Thread/Turn/Item + Thread Manager（Start/Resume/Fork/Interrupt/Steer） | `execution-mode.ts` 仅 plan/goal 提示词；RunState 扁平事件流 | A 侧：谱系层 + 控制平面 + 治理端口 |
| 多编排模式 + DAG 依赖并行 | 仅 ReAct 主循环 | A 侧：ReAct/PlanAndExecute/DAG 统一状态机 |
| Pi Resource Loader 显式装配 + 三层记忆门控 | 资源装配散落 project-instructions/system-prompt/exemplar | B 侧：装配层 + 治理层 + 适配层 |
| 自进化护栏（留出/单调/回滚）防 Zombie Agent | A-12 已产 π 护栏候选 | B 侧记忆治理加"多源独立证据"防污染 |

## 三、双开编写产出

| 实例 | 主题 | 产出模块 | 代码量 |
|---|---|---|---|
| A | 会话谱系与编排 | Thread/Turn/Item + ThreadManager start/resume/fork/interrupt/steer + 三编排模式 + DAG 拓扑 | types 800 + core 2810 字符 |
| B | 资源装配与记忆治理 | ResourceLoader + 三层记忆写入门控/提炼/冲突消解/检索预算/错误纠正 | types 716 + core 3091 字符 |

> 派单纪律备注：该模型输出"长代码+结构化 JSON"时多次吞掉键名前缀、撞 8000 token 上限。按 D-21/D-22 纪律收紧输出纪律（8 键逐字校验 + 代码≤5500 字符 + 双引号转义）+ 重派后，A/B 均完整解析。

## 四、对抗结果（各 8 条 finding，督导逐条写真裁决）

### A 攻 B（资源/记忆治理）

| 编号 | 严重度 | finding | 督导裁决 |
|---|---|---|---|
| A-1 | P0 | 单次来源重复 3 次伪造稳定事实 | **半真**：加长串能过门控（弱正则），但 `distill` 用 `\w+` 中文返回空→无法自动放大。终版补"多源独立证据+中文提炼" |
| A-2 | P0 | 哈希字典序裁决冲突致事实翻转 | **真**：终版改可信度优先 + 时间次之 |
| A-3 | P1 | 预算共享变量致后序层级饥饿 | **真**：终版改按层隔离 used |
| A-4 | P1 | 装配静默截断 + 同哈希溯源覆盖 | **真**：终版加 `dropped[]` 显式记录 + sourceId 溯源 |
| A-5 | P1 | 中文前缀正则绕过门控 | **真**：加长串实测 allow=true；终版前缀+结构双信号 |
| A-6 | P2 | 32 位哈希易碰撞 | **误报**：10 万次实测无碰撞 |
| A-7 | P2 | 词频提炼单一来源劫持 | 并入 A-1 终版处理 |
| A-8 | 观察 | 分层不清（装配/治理/检索混一起） | **真（架构级）**：终版端口化分层 |

### B 攻 A（编排/会话谱系）

| 编号 | 严重度 | finding | 督导裁决 |
|---|---|---|---|
| B-1 | P0 | fork 权限仅写 metadata 无强制收窄 | **真**：实测子线程可放宽到 `write:/etc`/permissive；终版 `GovernancePort.narrowPermissions` 越权即拒 |
| B-2 | P0 | steer 后旧循环仍在跑→双活跃 | **真**：终版 steer 先标记旧 turn interrupted |
| B-3 | P1 | 重复边致拓扑排序错 | **误报**：实测 `[(A,B),(A,B)]` 正确处理为 [A,B]；终版仍加边去重加固 |
| B-4 | P1 | step 无内置步数/时间上限 | **真（caller_traced）**：终版 `advanceOrchestration` 内置 maxSteps |
| B-5 | P2 | budgetTokens 仅写 metadata 无消费 | 观察（治理端口留口） |
| B-6 | P2 | step 可执行任意 IO 违反分层 | **真（架构级）**：终版改 `StepPort` 只返回意图，IO 由执行层注入 |
| B-7 | P2 | Item 缺 approval/file_change | **误报(fp=True)**：终版仍补齐两类 |
| B-8 | 观察 | 分层混杂、无接口隔离 | **真（架构级）**：终版端口化分层 |

**督导额外发现（双方均漏）**：A 提交的 `topoSortDAG` 有语法错误 `--indeg.get(v)!`（非空断言不能作赋值目标，不可编译）——确认架构产出必须经写真探针实跑，不能只看文本。

## 五、督导仲裁终版：强化架构分层（用户重点）

两个终版候选均按**单向依赖分层 + 端口可替换**组织：

**A 侧 `a13-orchestration.candidate.ts`（谱系层 → 治理端口 → 编排层 → 执行端口）**
- 谱系层：Thread/Turn（含 status）/Item（补 approval/file_change）
- 治理端口 `GovernancePort`：权限收窄、沙箱收窄，`defaultGovernance` 可注入替换
- 执行端口 `StepPort`：编排层只产出 StepIntent，IO/DB/网络由执行层注入（修 B-6 分层越界）
- 编排层：`advanceOrchestration` 内置 maxSteps 保终止；`topoSortDAG` 边去重+环检测

**B 侧 `a13-resource-memory.candidate.ts`（类型层 → 端口层 → 装配层 → 治理层 → 适配层）**
- 端口层 `HashPort`：可注入加密哈希；溯源改 sourceId，不靠哈希
- 装配层 `assemble`：确定性排序 + 预算裁剪 + `dropped[]` 显式记录
- 治理层：`writeGate` 多源独立证据 + 前缀/结构双信号；`distill` 中文友好+多源门槛；`resolveConflict` 可信度/时间裁决；`retrieveWithBudget` 按层隔离；`markFalsified` 彻底纠正

**写真探针 17/17 全绿**：所有对抗真 finding 被拦、误报不影响、端口可独立替换。探针实跑中又抓出终版 2 处真 bug（retrieveWithBudget 中文分词漏改、markFalsified 计数错）并修复——印证"实跑才算数"。

## 六、验收与红线

- 全量 vitest：**242 文件 / 2424 passed / 1 skipped**（基线一致）
- CI 判据：**21 文件 / 100 passed**（未 promote）；typecheck **EXIT=0**
- 红线：`src/` 与镜像一致零改动、`tests/` 零改动、CI 配置零改动、账本/tasks.json 零改动
- 候选仅在 `server/candidates/`；推送 `d11f813 → 1e865b0`

## 七、记录未实施（按红线，需单独授权）

1. 两个候选**未 promote 到 CI**、未接入 `src/`——真正落地内核需：① 授权改调用点；② 留出集离线评估管线（B 侧记忆治理需真实 embedding/存储适配器）。记 D-34。
2. `executionMode=plan/goal` 迁移到新编排状态机要改 `agent-loop.service.ts`（1549 行核心），改动面大——记 D-35 架构演进项。
3. 模型输出纪律问题（吞键名/截断）为派单工程问题，已通过纪律强化缓解，持续观察——记 D-36。
