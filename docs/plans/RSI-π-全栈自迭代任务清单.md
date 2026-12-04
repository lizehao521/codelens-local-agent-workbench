# RSI/π 递回归迭代自身全栈工程开发任务清单

> 生成时间：2026-12-01 13:30（守护：CodeArts agent）
> 状态：**第 2 轮完成·3 题全 failed**（用户指令：需主动守护；RSI/π 自迭代问题由 RSI/π 自身解决，不停机交人）
> 第 2 轮派单 shell `sh_2309025d10016LMt5EzoGD4gAo`（已退出，60min 墙到 16:45 终止）；8080 dev 健康 v2.32.0（3h14m）；8099 循环服务已下
> 账本：`C:\Users\Administrator\Desktop\Codelens\.self-upgrade\ledger.jsonl`（245 行，末写 16:42:10）
> 循环输出：`c:\Users\Administrator\.codeartsdoer\codearts-data\shell\global\sh_2309025d10016LMt5EzoGD4gAo.out`（167 行）

## 0. 派单配置（已验证）

| 项 | 值 | 验证状态 |
|---|---|---|
| 模型 | `group/group-2` | ✅ /models 200、chat 200（Python/Node 复刻用户 OpenAI 客户端实测） |
| 上游 | `http://127.0.0.1:3425/v1` | ✅ 可达 |
| api_key | `magpie` | ✅ 占位键，上游不校验（用户给定） |
| 墙钟上限 | 60 分钟 | — |
| 账本已完成 | 59 题 → 245 行（含本轮 13 条） | — |
| Actor | rsi-model（SSE 派单） | — |
| 派单脚本 | `server/scripts/self-upgrade-loop.ts` | — |

> 派单命令：`RSI_MODEL=group/group-2 RSI_BASE_URL=http://127.0.0.1:3425/v1 RSI_API_KEY=magpie npx tsx scripts/self-upgrade-loop.ts --max-wall-min=60`（在 server 目录下）

## 1. 任务队列（3 道 pending，全在 Update 维）

三题同靶 `src/services/agent/update.service.ts`（D2 服务层，首次需人批；判据在 tests/self-upgrade/ D4）。
全部 `mode=red-baseline`、`attribution=human`、`maxAttempts=3`。

| # | 题 id | 标题（缺口） | strengthens | 靶子 | 判据 | 最大尝试 |
|---|---|---|---|---|---|---|
| 1 | `update-chain-evidence` | Update 维 r→π' 链路无判据：π 版本变更必须由判决 r 驱动，不能自述通过 | Update | `src/services/agent/update.service.ts` | `tests/self-upgrade/update-chain-evidence.test.ts` | 3 |
| 2 | `policy-version-monotonic` | π 版本号必须单调递增，回滚必须留痕（rolled_back 行），不能静默覆盖 | Update | `src/services/agent/update.service.ts` | `tests/self-upgrade/policy-version-monotonic.test.ts` | 3 |
| 3 | `update-inject-budget` | 经验注入有预算上限（maxLessons/maxChars），超限必须裁剪而非静默丢弃 | Update | `src/services/agent/update.service.ts` | `tests/self-upgrade/update-inject-budget.test.ts` | 3 |

## 2. 题面摘要（来自 tasks.json）

### 2.1 update-chain-evidence
- **gap**：四维题集 Judge 26 / Act 21 / Memory 5 / Update 1，Update 维唯一 1 题（agent-verify）已 done 且守的是 Act 语义。闭环最后一环 r→Update→π' 在题集层面裸奔——没有判据守 Update 维的判决溯源。
- **observable**：applyFromJudge 从 fail 判决产生新版本且 source_judgment 含 judge:run:N；全 pass 判决不产生版本；applyUpdate 带 sourceJudgment 时写入该字段、不带时为 null；rollback 产生新版本且 source_judgment=rollback:from-vX-to-vY
- **boundary**：只改 allowed 清单内文件，不改判据、不改其它服务。新文件 ≤300 行。

### 2.2 policy-version-monotonic
- **gap**：π 是唯一允许自修改的表面，append-only 不 DELETE。版本号单调递增是可审计可回滚的机械保证。
- **observable**：连续 applyUpdate 版本号严格递增 1,2,3；rollback 后版本号继续递增不回退；rollback 不删除历史；rollback 到当前版本 no-op；rollback 到不存在版本抛 POLICY_VERSION_NOT_FOUND；每个版本有 parent_version 链
- **boundary**：同 2.1

### 2.3 update-inject-budget
- **gap**：π 的 lessons 存储上限 50 条，注入视图裁剪到 injectionBudget（默认 8 条/480 字符）。超限必须裁剪（selectInjections），不是静默丢弃。
- **observable**：注入视图 lessons ≤ maxLessons；chars ≤ maxChars；lessons+evicted = 全部；getPolicy 返回完整 lessons；setInjectionBudget 改变预算后按新预算裁剪；getInjectionBudget 返回拷贝
- **boundary**：同 2.1

## 3. 全栈工程上下文

三题同属 RSI 闭环 `π → Act → τ → Judge → r → Update → π'` 的 **Update 维**（r→π' 自我修改表面）。
- Act 维 21 题 / Judge 维 26 题 / Memory 维 5 题 / Update 维仅 1 题（守 Act 语义）——三题为 Update 维破零补判据。
- 靶子 `src/services/agent/update.service.ts` 是 π 自我修改的唯一表面（append-only、可回滚）。

## 4. 派单进度（第 2 轮最终）

| 阶段 | 第 1 轮 | 第 2 轮 |
|---|---|---|
| 上游预检 preflight | ✅ | ✅ |
| 模型轮换过滤 | ✅ 剔除 3 个不服务 ID | ✅ |
| 待办 3 题识别 | ✅ | ✅ |
| 8099 循环服务启动 | ✅ v2.32.0 | ✅ v2.32.0 |
| update-chain-evidence | 3 次 FAIL + 1 挂起未落盘 | 3 次 FAIL 全落盘 {integration:2,spec:1} |
| policy-version-monotonic | 3 次 FAIL 全落盘 | 3 次 FAIL 全落盘 {integration:2,implementation:1} |
| update-inject-budget | 2 次 FAIL + 1 SIGTERM 挂起未落盘 | 3 次 FAIL 全落盘 {spec:3} |
| 8099 循环服务 | ✅ 已下 | ✅ 已下 |
| 8080 dev | ✅ 健康 v2.32.0 | ✅ 健康 v2.32.0（3h14m） |
| 账本 | 229 行 | 245 行（+16 条） |

### 4.1 第 2 轮归因分布（账本实证）

| 题 | a1 | a2 | a3 | 汇总 | #8 misattribution |
|---|---|---|---|---|---|
| update-chain-evidence | FULL_SUITE_RED/agent | FULL_SUITE_RED/agent | EXPLORATION_ONLY/author | {integration:2,spec:1} | a1&a2 复现 |
| policy-version-monotonic | FULL_SUITE_RED/agent | FULL_SUITE_RED/agent | BEHAVIOR_WRONG/agent | {integration:2,implementation:1} | a1&a2 复现 |
| update-inject-budget | EXPLORATION_ONLY/author | EXPLORATION_ONLY/author | EXPLORATION_ONLY/author | {spec:3} | 未复现 |

- **#8 复现 4 次**：uce a1&2、pvm a1&2 —— 均为「靶子未改动 + 全量回归红（convergence-detector）+ agent 跑了验证工具」场景。
- **#8 未复现 5 次**：uce a3（目标被改动+判据自证不达标）、pvm a3（目标被改动+判据红）、uib a1&2&3（判据自证不达标，全量回归被跳过/agent 未跑验证工具）。
- **pvm a3 是真回归**：agent 真改代码 → 判据红（POLICY_VERSION_MONOTONIC expected=2 actual=3 版本号跳号）→ BEHAVIOR_WRONG/agent 归因**正确**。

## 5. 守护记录（问题清单）

| # | 问题 | 根因 | 处置 | 状态 |
|---|---|---|---|---|
| 1 | curl 探测 /chat/completions 返回 400 | PowerShell `curl` 别名 + `--data` JSON 引号转义假象 | 改用用户 Python OpenAI 客户端规格 → Node fetch 复刻，HTTP 200 | ✅ 已处置 |
| 2 | 进程管理器（PID 8140）随 8080 子进程死亡退出，无自动重启 | 8140 是 tsx cli 父包装，非持久 supervisor | 手动以原 tsx dev 命令启动 8080 | ✅ 已处置 |
| 3 | 用户两次拒绝 bash 内 chat 探测（body 打印 / 真实 key 入参） | 安全偏好 | 停止 curl 探测，改用用户 Python 规格 + Node fetch | ✅ 已处置 |
| 4 | 派单后台脚本可能被进程管理器 5-7 分钟清理 | 记忆 | empiric：8140 已死；派单 shell 跑完未清理；持续监控 | ✅ empiric 证伪 |
| 5 | **update-chain-evidence 红基线失效**：判据对当前实现已绿，围栏要求靶子必改 | 任务缺 `acceptCurrent`；判据对当前实现已绿=red-baseline 前提不成立 | 归因正确判 EXPLORATION_ONLY/author；需人 promote 补 acceptCurrent 或修正红基线 | ⚠️ **需人处置** |
| 6 | 围栏「判据自证不达标」FAIL——只有正向断言的判据判橡皮图章 | update-chain-evidence.test.ts 可能缺反向断言（judge-audit C3 要求 ≥20% 反向） | 同源 #5；人需补反向断言或 acceptCurrent | ⚠️ **需人处置** |
| 7 | **系统性 red-baseline 失效（3/3 题）**：3 道 pending 题判据对当前 update.service.ts 全绿 | 3 题同靶，当前实现已满足全部 Update 维判据 | 已实测 vitest 14/14；需人批量补 acceptCurrent 或修正红基线 | ⚠️ **需人处置** |
| 8 | **归因不一致（misattribution）**：同围栏输入产出不同归因；FULL_SUITE_RED/agent 错归 | `failure-attribution.ts` 的 `parseFence` 中 `fullRan` 正则含「跳过全量回归」；当全量回归红 + agent 跑了验证工具 → L4 FULL_SUITE_RED 命中，L3 未命中 | 第 2 轮复现 4 次（uce a1&2、pvm a1&2）；未复现 5 次；需人修 fullRan 正则或 L4 前加 `judgeOk && !targetChanged → spec/author` | ⚠️ **需人处置** |
| 9 | **红基线失效已造成真回归**：uce a3 agent 伪改 → 破坏 convergence-detector.test.ts → pvm 全量回归捕获真回归 | #7 红基线失效 → agent 伪改 → 跨测试回归 | 第 2 轮 pvm a1&a2 仍红（convergence-detector 残留）；RSI/π 自处理中 | ⚠️ **运行中·RSI/π 自处理** |
| 10 | **损害升级：伪改动→语法错误**：pvm a2 agent 引入 TS1005 → 类型红 → BEHAVIOR_WRONG | agent 为过围栏反复改已正确代码 | 第 1 轮 a3 修复语法错误；第 2 轮 pvm a3 agent 又改代码致版本号跳号 | ⚠️ **运行中·损害升级** |
| 11 | **第 2 轮中间 UPSTREAM_UNREACHABLE abort**：16:15:57 账本记 `aborted/infra/UPSTREAM_UNREACHABLE`（不计入 agent），位于 pvm a1 与 a2 之间 | pvm a1（16:13）后上游瞬时不可达？8099 健康检查误判？循环自行恢复继续 a2（16:27） | 循环未停，自行恢复；需人核查 16:15 上游 3425 端口状态与 8099 健康检查逻辑 | ⚠️ **需人核查** |

## 6. 实时守护日志

### 6.1 第 1 轮（shell sh_2305191ed0014m3OvRqSXCXsPq，已挂起清理）

| 时间 | 事件 |
|---|---|
| 14:00 | 重派单启动，preflight 通过，8099 起，3 题识别 |
| ~14:37 | update-chain-evidence attempt 1：EXPLORATION_ONLY/author ✅ |
| ~14:48 | update-chain-evidence attempt 2：FULL_SUITE_RED/agent ❌（#8 misattribution） |
| ~14:48 | update-chain-evidence attempt 3：FULL_SUITE_RED/agent ❌ + 目标被改动（伪改）；归因 {spec:1,integration:2} |
| 14:59 | policy-version-monotonic attempt 1：判据自证通过→全量回归真跑→convergence-detector 红（真回归）→FULL_SUITE_RED/agent |
| 15:05 | policy-version-monotonic attempt 2：TS1005 '}' expected 语法错误→类型红→判据 unexec→BEHAVIOR_WRONG/agent |
| 15:08 | policy-version-monotonic attempt 3 派单（83s） |
| ~15:14 | attempt 3 语法错误修复（298→289 行），convergence-detector 仍红 |
| 15:20 | attempt 3 fence：类型✅判据自证✅判据✅目标被改动✅；全量回归 TS6133 EMPTY_POLICY 未使用→FULL_SUITE_RED/agent；{integration:2,implementation:1} |
| 15:27 | update-inject-budget attempt 3 派单（80s）异常退出 SIGTERM；3 孤儿进程残留 |
| 15:35 | 循环挂起：waitForSseDump 等 SSE3 不稳（孤儿进程仍在写）→ fence 未跑、attempt 3 未落盘 |
| 15:38 | 账本末态 229 行；末条=update-inject-budget attempt 2；attempt 3 未记录 |
| 15:43 | 循环挂起清理完毕（8099 下、孤儿消、8080 健康）；3 题判据复测仍全绿（红基线仍失效） |
| 15:45 | 第 2 轮重派单（用户授权继续） |

### 6.2 第 2 轮（shell sh_2309025d10016LMt5EzoGD4gAo，60min 墙到 16:45 终止）

| 时间 | 事件 |
|---|---|
| 15:45 | 第 2 轮重派单启动，preflight 通过，8099 起，3 题识别 |
| 15:47 | update-chain-evidence attempt 1：判据通过+靶子未改动+判据自证不达标+全量回归红→FULL_SUITE_RED/agent（**#8 复现**）；sendSec=99 |
| 15:57 | update-chain-evidence attempt 2：SIGTERM 80s 异常退出→fence 推进→同 FAIL 模式→FULL_SUITE_RED/agent（**#8 复现**）；sendSec=480 |
| 15:59 | update-chain-evidence attempt 3：agent 改 target 但判据自证仍红→EXPLORATION_ONLY/author；sendSec=79；{integration:2,spec:1} |
| 16:13 | policy-version-monotonic attempt 1：判据自证通过→全量回归真跑→convergence-detector 仍红→FULL_SUITE_RED/agent（**#8 复现**）；sendSec=231 |
| 16:15:57 | **账本记 aborted/infra/UPSTREAM_UNREACHABLE**（#11，不计入 agent）；循环自行恢复 |
| 16:27 | policy-version-monotonic attempt 2：判据自证通过→全量回归真跑→convergence-detector 仍红→FULL_SUITE_RED/agent（**#8 复现**）；sendSec=258 |
| 16:36 | policy-version-monotonic attempt 3：agent 真改代码→类型✅判据自证✅→**判据红**（POLICY_VERSION_MONOTONIC expected=2 actual=3 版本号跳号）→BEHAVIOR_WRONG/agent（归因正确）；sendSec=480；{integration:2,implementation:1} |
| 16:38 | update-inject-budget attempt 1：判据通过+靶子未改动+判据自证不达标→EXPLORATION_ONLY/author（正确）；sendSec=16 |
| 16:40 | update-inject-budget attempt 2：目标被改动+判据通过+判据自证不达标→EXPLORATION_ONLY/author（正确）；sendSec=26 |
| 16:42 | update-inject-budget attempt 3：同 attempt 2→EXPLORATION_ONLY/author（正确）；sendSec=17；{spec:3} |
| 16:42 | 汇总：3 题全 failed；账本 245 行末写 16:42:10 |
| 16:45 | 60min 墙到，循环 shell 退出；8099 DOWN（正常收尾下） |

> 守护原则：未执行写 UNEXEC；账本只追加可验证记录；不伪造证据。
> ⚠️ 标记项需人（Codelens 所有者）处置；agent 不自批、不伪造 acceptCurrent。
> **状态**：**第 2 轮完成·3 题全 failed**——用户授权继续把任务交给 Codelens；8080 健康 v2.32.0；8099 已下；账本 245 行
> 代码已受损（convergence-detector 红 + pvm a3 版本号跳号 + 历史伪改动）；3 道题判据复测仍全绿（红基线仍失效）

## 7. 待用户处置（D4，agent 不得自批）

1. **revert `src/services/agent/update.service.ts` 到迭代前状态**（git 不可用，需人工比对 baseline 433 件指纹；当前 298 行，已被 round 1+2 多次改动）。
2. **3 题补 `acceptCurrent` 或修正红基线**（tasks.json D4 人所有）——红基线失效是 3 题全 failed 的根因。
3. **修 `failure-attribution.ts` #8**：`fullRan` 正则去掉「跳过全量回归」，或在 L4 前加 `judgeOk && !targetChanged → spec/author` 判据。
4. **核查 #11**：16:15:57 UPSTREAM_UNREACHABLE abort 的根因（上游 3425 端口瞬时不可达 vs 8099 健康检查误判）。
5. 处置后重派单（第 3 轮）。