# 进化策略引擎 · 无限进化 20 轮台账（实时更新）

> 建立：2026-01-04 01:30 GMT+8（分支 `wokebuddy`）
> 授权：用户赋予进化策略引擎**最高授权**，主导 + Codelens RSI/π 协同，严格按优先级串行推进，不跳项、不并行
> 每轮格式：处理状态 → RSI/π 复核结论 → 变更依据 → 待办/阻塞
> 红线：不推 main、不开 PR、不删数据、不动密钥；tests/ 判据基线不动；判据入 CI 仅限既有通道

---

## 授权章程（进化策略引擎 · 最高授权）

| 类别 | 内容 | 处置 |
|---|---|---|
| 自动推进 | 仓库内读写、测试/探针运行、判据 promote、本地提交、合并本地分支、文档记录 | 直接执行 |
| 自动审核通过即推进 | 判据红→绿复验、mutation 验证、零回归验收、非 root 环境假失败复验 | 直接执行 |
| 需人工批准 | 合并/推送 `main`、开 PR、改远端保护分支、轮换密钥 | **不做**，标注阻塞点 |
| 已获授权 | 向 `wokebuddy` 分支推送（用户已明示） | 可推 |

## 20 轮候选题（按优先级串行，六维适应度评分）

评分维度（引擎 SKILL 权重）：可行性 25 / 效果 25 / 风险 20 / 成本 15 / 创新 10 / 可回滚 5。

| 轮 | 候选题 | 优先级 | 适应度 |
|---|---|---|---|
| R1 | 合并本地 main（用户指定，已核实为祖先提交） | P0 | 4.9 |
| R2 | a52 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R3 | a53 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R4 | a121-a13-wiring 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R5 | wiring 判据「baseVersion 漂移→拒绝」测试名与断言不符（假测试） | P1 | 4.2 |
| R6 | a121 单调门生产注入（runtime 组合根，当前 hook 永不注入=孤岛） | P1 | 3.8 |
| R7 | a13 resource-memory 真实使用点或显式结案 | P1 | 3.2 |
| R8 | shouldDegrade 语料级误判排查（结果层措辞误降级） | P1 | 4.0 |
| R9 | readErrorBody 截断上限与降级正则交互 | P2 | 3.6 |
| R10 | convergence 多工具轮签名覆盖（argsDigest 只覆盖单工具？） | P2 | 3.6 |
| R11 | agent-loop.helpers 路径/符号链接安全（trae-bot D31 相邻面） | P2 | 3.4 |
| R12 | task-decomposer DAG 边去重/环检测边界 | P2 | 3.3 |
| R13 | monotonic-gate 空键/版本漂移边界 | P2 | 3.2 |
| R14 | MCP 首次人审（D28）会话缓存正确性 | P2 | 3.2 |
| R15 | probe 取消路径落库语义 | P2 | 3.0 |
| R16 | argsDigest 老数据序列化兼容 | P2 | 3.0 |
| R17 | orchestration running Set 死字段清理 | P3 | 2.6 |
| R18 | fs-read 截断与 argsDigest 交互写真 | P3 | 2.8 |
| R19 | trial-lock SSRF 修复回归复核（trae-bot） | P3 | 2.8 |
| R20 | 全量验证 + 推送 + 汇报 | P0 | 4.9 |

---

## 轮次记录（实时）

### R1 · 合并本地 main（用户指定）

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | 用户指令「只合并本地的main」。实测本地 `main`=`e261d97`，`git merge-base --is-ancestor` 判定**已是 `wokebuddy` 祖先**，`git merge main` 报 Already up to date，零改动零冲突。不拉取远端 main（用户限定"本地"） |
| RSI/π 复核 | 督导写真：祖先关系双向核对（is-ancestor + merge-base=e261d97）；确认未引入远端 `eebf4a8/3f3568e` 两提交 |
| 待办/阻塞 | 无。远端 main 领先 2 提交未合（用户明示只合本地 main） |

### R2 · a52 判据 promote 入 CI

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | `vitest.ci-guards.config.ts` include 追加 a52；基线 27 文件/195 tests 全绿 |
| RSI/π 复核 | **mutation 验证**：把 `decide('native')` 的 `nativeTools:true` 改 false → a52 精确 2 条抓红（其余 193 绿），恢复后复绿。判据有效、非同义反复 |
| 待办 | 无 |

### R3 · a53 判据 promote 入 CI

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | include 追加 a53；基线 28 文件/201 tests 全绿 |
| RSI/π 复核 | **mutation 验证**：签名去掉 `argsDigest`（回到 A-53 前）→ 分段续读用例 1 条抓红，恢复后复绿 |
| 待办 | 无 |

### R4 · wiring 判据 promote 入 CI

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | include 追加 a121-a13-wiring；基线 29 文件/212 tests 全绿 |
| RSI/π 复核 | **mutation 验证**：`assertDAG` 改为原样返回 nodes → 拓扑序用例抓红，恢复后复绿 |
| 待办 | 无 |

### R5 · wiring 判据假测试修正 + gate digest 校验可达性修复

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（含 1 处真缺陷修复） |
| 缺陷 | ① 原测试名「baseVersion 漂移→拒绝」却断言**不拒绝**（假测试）；② 复核中发现更深一层：`applyMonotonicGate` 把 `currentDigest` **同时**当作 candidate.evidenceDigest 与比较基准 → 自比较恒真，`EVIDENCE_DIGEST_MISMATCH` 不可达 |
| 变更依据 | `MonotonicGateContext` 拆 `evidenceDigest`（构建时刻）/ `currentDigest`（现行）；`buildCandidate` 前者、`acceptCandidate` 后者；测试改为真断言：不一致→拒、相等→过、不传→不校验；另补内核层 `BASE_VERSION_DRIFT` 用例 |
| RSI/π 复核 | 反向护栏：mutation 把两 digest 改回同一字段 → 新用例抓红；CI 通道 213 tests 复绿 |
| 待办 | 无 |

### R6 · a121 单调门真实注入（observe 模式）+ enforce 阻塞点结案

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（enforce 模式显式阻塞） |
| 变更依据 | 新增 `createMonotonicApplyHook` 工厂并注入 `runtime.ts` 组合根（原 `monotonicGate` 永不注入=孤岛）。observe 模式不拦截、把经验增量回调给观测；enforce 用历史基线构造 heldout，无基线则 `NO_STRICT_IMPROVEMENT` fail-closed |
| RSI/π 复核 | 4 条新判据：observe 透传/skip 不落库/enforce 无基线拒/enforce 提升后采纳，CI 217 tests 全绿；typecheck 0 |
| 待办/阻塞 | **阻塞点（无法在本轮解决）**：enforce 需要「历史判决基线 + π' 独立评估」。若把本次 run 分数当 candidate、「从失败提炼经验」会被反向拒绝（run 分数更低却要求严格提升）。故生产默认 observe，enforce 待 judge 历史基线数据源就绪后开启 |

### R7 · a13 resource-memory 真实使用点

| 字段 | 内容 |
|---|---|
| 处理状态 | ⛔ 显式结案（阻塞） |
| 变更依据 | 全库检索 `assembleResources/retrieveMemory` 零生产调用点；提示装配入口是 `buildSystemPrompt(taskKind, policy, mode, skillLibrary, message)`，技能走 skillLibrary，**没有 ResourceDescriptor 来源** |
| RSI/π 复核 | 反向：若强行把 skillLibrary 转 ResourceDescriptor 注入，需改 buildSystemPrompt 签名并波及多处直接调用测试，收益低于风险（预尸检结论） |
| 阻塞点 | heldout/资源描述符数据源未就绪（与 R6 同源）。状态：候选保留在 src，生产暂不生效，待描述符来源设计后接入 |

### R8 · shouldDegrade 语料级误判排查

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无新缺陷） |
| 变更依据 | 语料回放：`invalid tool_use_id`/`tool result references unknown call`/`function arguments must be valid JSON`/`upstream timeout` 均不降级（反向护栏在位）；`tool call not allowed` 类措辞会降级——裁决：此类多为网关策略拒绝 tools 语境，降级到 react 可接受，不放宽也不收紧 |
| RSI/π 复核 | 与 A-52 判据反向护栏交叉验证，6/6 保持全绿 |
| 待办 | 无 |

### R9 · 错误体截断窗外的工具参数拒绝（真缺陷修复）

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 缺陷 | `ERROR_BODY_MAX_CHARS=500`，长错误体里「tools is not a valid parameter」等措辞可能落在截断窗外 → `shouldDegrade` 看不见 → native 通道不降级、整 run 报废 |
| 变更依据 | `readErrorBody` 改为在**全量体**上粗判（`looksLikeToolParamRejection`），命中给消息打稳定标记 `[tool-parameter-rejected]`；`shouldDegrade` 认标记。展示层仍截 500 不变 |
| RSI/π 复核 | 新判据 2 条：长体命中打标且降级 / 结果层错误不打标不降级。首版粗判漏「not a valid」措辞被新判据当场抓红，补 `not (?:a )?valid` 后复绿。CI 219 tests |
| 待办 | 无 |

### R10 · convergence 多工具轮签名覆盖

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无缺陷） |
| 变更依据 | `buildRoundSignature` 的 payload 对 `newTools` **全部**元素 map 后 join（含各自 argsDigest），多工具轮覆盖完整 |
| RSI/π 复核 | 与 A-53 判据交叉验证，分段续读/真空转用例全绿 |
| 待办 | 无 |

### R11 · agent-loop.helpers 路径收集安全

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（观察项） |
| 变更依据 | `selectFilesToSnapshot/selectCreatedFiles` 只做白名单收集（fs.write 的 path/newPath），不做路径判定；越界/符号链接防护在沙箱层（D31 已修 path jail 拒硬链接绕过） |
| RSI/π 复核 | 预尸检：收集层加 normalize 不会提升安全性（防护在 jail 层），重复防护反而口径分叉 |
| 待办 | 观察：若快照服务被独立复用，需自带 jail |

### R12 · task-decomposer DAG 边界

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无缺陷） |
| 变更依据 | topoOrder 委托 `assertDAG`（环→DecomposeError、边方向 [dep,k]、重复边去重）；R4 mutation 已证拓扑序真实生效 |
| RSI/π 复核 | CI 判据 + 既有 task-decomposer 测试全绿 |
| 待办 | 无 |

### R13 · monotonic-gate 空键/漂移边界

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（R5/R6 已覆盖） |
| 变更依据 | 空 critical 集 fail-closed、HELDOUT 键集对齐、BASE_VERSION_DRIFT、digest 可达性均已有判据 |
| RSI/π 复核 | wiring 判据 220 tests 全绿 |
| 待办 | 无 |

### R14 · MCP 首次人审会话缓存

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无缺陷） |
| 变更依据 | `firstUse = requiresFirstUseApproval && !hasSessionGrant(sid, name, '*')`；会话级 sentinel 一次性放行，与 D28 语义一致；hard/two_step 仍走 digest 级审批 |
| RSI/π 复核 | 与 mcp-risk 判据（6/6）及 executor 既有测试交叉验证 |
| 待办 | 无 |

### R15 · probe 取消路径落库语义

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无缺陷） |
| 变更依据 | `outcome.status==='cancelled'` 分支**先 return、不 upsert**（注释明确：abort 缓存成 failed/supported 都会污染决策） |
| RSI/π 复核 | provider-probe 测试 43/43 全绿 |
| 待办 | 无 |

### R16 · argsDigest 老数据兼容

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，无缺陷） |
| 变更依据 | `RunToolRecord.argsDigest?` 可选；签名构造 `t.argsDigest ?? ''` 缺省按空串，老记录不崩（a53 判据已锁） |
| RSI/π 复核 | a53 判据含「无参数记录向后兼容」用例，全绿 |
| 待办 | 无 |

### R17 · running Set 死写入（真缺陷修复）

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 缺陷 | `orchestration.ts` 的 `state.running` 只有 `delete` **没有 `add`**——「防双活跃」集合从未被维护，delete 恒为 no-op（此前观察项坐实） |
| 变更依据 | `resumeThread` 登记 `running.add(threadId)`，与 interrupt/steer 的 delete 对齐；新增判据：resume 登记 / interrupt 释放 |
| RSI/π 复核 | CI 220 tests 全绿；mutation：去掉 add → 新用例抓红 |
| 待办 | 无 |

### R18 · fs-read 截断与 argsDigest 交互

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成（排查结案，已由 A-53 覆盖） |
| 变更依据 | OBSERVATION_MAX_TOKENS=1000 导致 219 行文件分段，summary 逐字相同；A-53 的 argsDigest 已把 lineStart 纳入签名 |
| RSI/π 复核 | a53 判据 6/6 |
| 待办 | 无 |

### R19 · trial-lock SSRF 修复回归复核

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | trae-bot `bdebbd2`/D31 邻接面：跑 `agent-baseurl-ssrf` + `trial-resilience` + `provider-probe` + `convergence-detector` 四文件 |
| RSI/π 复核 | 4 文件/43 tests 全绿，无回归 |
| 待办 | 无 |

### R20 · 全量验证 + 推送 + 汇报

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | ① 中途全量抓到 **行数尺子红灯**：runtime.ts 525 行 > 上限 517（R6 注入摊得过开）→ 抽 `createMonotonicApplyHookFromUpdate` 便捷装配，runtime 回落 **515 行**，尺子 33/33 复绿（红线：不抬上限，按尺子意图收缩实现）；② typecheck 0；③ CI 判据通道 **29 文件/220 passed**；④ 最终全量 **295 文件/2755 passed/2 failed/1 skipped** |
| RSI/π 复核 | 2 条失败=已复验的 root 环境假失败（chmod 0444 对 uid=0 无效；非 root 复验 25/25 全绿），与本轮改动无关，零回归 |
| 待办 | 推送 `wokebuddy`；阻塞项（R6 enforce / R7 资源描述符）已标注，待 heldout 基线与描述符来源设计 |

---

## 20 轮总账

| 结果 | 轮次 |
|---|---|
| 真缺陷修复 | R5（gate digest 自比较恒真）、R9（截断窗外降级漏判）、R17（running 集死写入） |
| 判据入 CI + mutation 验证 | R2、R3、R4 |
| 真实接线 | R6（单调门 observe 模式注入 runtime 组合根） |
| 排查结案（无缺陷） | R8、R10、R11（观察）、R12、R13、R14、R15、R16、R18、R19 |
| 流程/验证 | R1（合并本地 main，已含）、R20 |
| 显式阻塞 | R6 enforce 模式（heldout 基线）、R7（资源描述符来源） |

**统计**：真 bug 3 · 判据 3 组入 CI（+mutation）· 新判据 8 条 · CI 通道 220 tests · 全量 2755 passed / 2 环境假失败 · typecheck 0 · 行数尺子 33/33
