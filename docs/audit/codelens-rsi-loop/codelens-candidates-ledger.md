# CodeLens 候选题处理台账（实时更新）

> 建立时间：2026-12-03 18:05 GMT+8
> 授权：用户赋予最高授权权限，主导 + Codelens RSI/π 双开协同，严格按优先级串行推进
> 分支：`rsi-pi-inkling-20261203`（基于 e261d97，main 未动）
> 规则：每项完成 → Codelens 双开 RSI/π 复核 → 记录状态/结论/依据/待办；可自动审核的自动推进，无法解决的标注阻塞点

---

## 候选全景

| 类别 | 数量 | 状态 |
|---|---|---|
| 已 promote 到 CI 的判据 | 21+3 guard | ✅ 完成（含 A-14/15/16 guard 在 ci-guards 第 47/49/51 行） |
| 未 promote 架构 design 候选 | 6 | 待推进（P1） |
| 未 promote 历史判据候选 | 11 | 待写真验证（P2） |
| A-17 新确诊真 bug | 1 | 待新增候选判据（P0） |

---

## 处理台账（按优先级串行）

### P0 · A-17 新确诊真 bug：空正文续写循环

| 字段 | 内容 |
|---|---|
| id | A-17-F2 |
| 状态 | ✅ 完成（写真 8/8 + 双开复核 8/8，无新增真 bug，未推送） |
| 缺陷 | `output-continuation.ts` 的 `shouldRetryTruncated` 不检查正文是否为空；高 reasoning 模型把预算烧光、正文为空 + `finish_reason=length` 时仍触发续写 → 落空锚点 → 再烧 → 循环 max 次、产出恒空 |
| 写真依据 | A-17 写真探针 8/8：空正文+length+无工具 => shouldRetryTruncated=true；空正文落盘 assistant(content='') |
| 变更方向 | 判据先入 `candidates/a17-empty-text-continuation.guard.candidate.ts`；修复：空正文时不走"续写锚点"路径，改为放大预算重跑（不带续写指令）或判为需更大容器 |
| RSI/π 复核 | ✅ 双开各 5 finding，追调用方写真 8/8：2 条 P0/P1 驳回（计数有主循环递增/次数用尽诊断公共可达）、3 条列观察/权衡 |
| 待办 | 统一推送时把判据加入 CI 入口（ci-guards）；备份在 /workspace/a17-backup/ |
| 阻塞点 | 无（仓库分叉已按用户选 1 rebase 到 6f2243c 解决） |

### P1 · 架构 design 候选（6 项）

| # | 候选 | 写真基线 | 状态 | 变更依据 | RSI/π 复核 | 待办/阻塞 |
|---|---|---|---|---|---|---|
| 1 | a121-monotonic-accept | 14/14 全绿（D-30）；新基线重跑 14/14 | ✅ 已 promote 到 src（双开复核通过，未推送） | 最高授权：promote 为 src/services/governance/monotonic-accept.ts（纯函数 166 行）+ guard 判据 15/15 + CI 入口。双开各 5 finding，写真 7/7：F-1/F-3/F-4 驳回（critical 缺键/Infinity/baseVersion undefined 均 reject）、F-2 设计确认（digest 可选）、F-5 真实权衡 | ✅ 双开各5 finding，写真7/7 | **待办**：未接 applyFromJudge 调用点（有意分阶段落地，与 A-14/15 同构），生产拦截暂为零；统一推送时随分支推 |
| 2 | a13-orchestration | 17/17 全绿（D-34）；新基线 17/17 | ✅ 已 promote 到 src（双开复核通过，未推送） | 最高授权：promote 为 src/services/governance/orchestration.ts（168 行）+ guard 判据 13/13 + CI 入口。落地态暴露并修复 1 处 TS 严格模式缺陷（interruptThread 的 current 加 ??null 兜底）。双开各 5 finding，写真 8/8：steer 双活跃/interrupt 残留/fork fail-open/DAG 重复边/写门/证伪全部驳回 | ✅ 双开各5 finding，写真8/8 | **观察**：running Set 字段从未被维护（死字段），但 turn 状态机正确无双活跃；**待办**：未接 agent-loop/runtime（有意分阶段），生产暂不生效 |
| 3 | a13-resource-memory | 17/17 全绿（D-34）；新基线 17/17 | ✅ 已 promote 到 src（双开复核通过，未推送） | 最高授权：promote 为 src/services/governance/resource-memory.ts（141 行）+ guard 判据（与 orchestration 合并 13/13）+ CI 入口。写真证伪后检索不含错误事实、单一来源重复3次拒、distill 同源去重均成立 | ✅ 同上写真8/8 | **待办**：未接真实 embedding/存储适配器（有意分阶段） |
| 4 | a14-permission-contract | 写真已过（D-37 51/51） | ✅ 内核已落地 src/governance/ | D-39 授权落地 | 已由双开审查（修4真bug） | 候选为 design 源，内核已落地，无需重复 |
| 5 | a14-decision-audit | 写真已过（D-37） | ✅ 内核已落地 src/governance/ | D-39 授权落地 | 已由双开审查 | 同上 |
| 6 | a15-budget-guard | 写真已过（D-41/42/43） | ✅ 内核已落地 src/governance/ | D-43 授权 promote | 真双开复核 24/24 | 同上 |

> 注：4/5/6 的 design 候选内核已落地，本轮只需确认"design 候选与落地实现一致"，不重复 promote。

### P2 · 历史判据候选（11 项）—— 18:55 状态变更：远端已全部 promote

> 关键变化：远端 main 6f2243c 已把 P2 全部 11 项 promote 成正式 tests（`server/tests/self-upgrade/*.test.ts`），project-instructions 连源码都落地。本轮不再"从候选推进"，转为"复核已 promote 实现是否全绿有效"。

| # | 候选 | 远端 promote 产物 | 状态 | 写真/复核结论 | 待办/阻塞 |
|---|---|---|---|---|---|
| 1 | checkpoint-disabled-noise | tests/self-upgrade/checkpoint-disabled-noise.test.ts | 🔵 待跑绿验证 | — | 跑全量确认 |
| 2 | context-compaction-retry | tests/self-upgrade/context-compaction-retry.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 3 | dispatch-evidence-recovery | tests/self-upgrade/dispatch-evidence-recovery.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 4 | fs-list-symlink-follow | tests/self-upgrade/fs-list-symlink-follow.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 5 | fs-read-keyword-truncated-false-positive | tests/self-upgrade/fs-read-keyword-truncated-false-positive.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 6 | fs-read-oob-line-window-silent-empty | tests/self-upgrade/fs-read-oob-line-window-silent-empty.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 7 | fs-read-truncated-flag-false-positive | tests/self-upgrade/fs-read-truncated-flag-false-positive.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 8 | fs-write-json-escape-recovery | tests/self-upgrade/fs-write-json-escape-recovery.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 9 | project-instructions | src/services/agent/project-instructions.ts + test | 🔵 待跑绿验证 | — | 同上 |
| 10 | rsi-exec-tool-unapproval | tests/self-upgrade/rsi-exec-tool-unapproval.test.ts | 🔵 待跑绿验证 | — | 同上 |
| 11 | sys-exec-truncated-flag-off-by-reserve | tests/self-upgrade/sys-exec-truncated-flag-off-by-reserve.test.ts | 🔵 待跑绿验证 | — | 同上 |

---

## 实时进度日志

- 18:05 台账建立，候选全景盘点完成（40 候选主体，21+3 已 CI，17 待推进，1 新增）
- 18:44 ⚠️ **发现仓库分叉，暂停推进**：`git fetch origin` 后远端 main 从 e261d97 前进到 6f2243c（7 个新提交，242 文件变更）。这批提交来自另一条同步链路（非本会话），做了两件与本轮直接相关的事：① 把无限词元推到极致——schema maxTokens 上限与 output-budget CAP 从 65536 → **1,048,576**；② 把我台账 P2 的多项历史判据候选 promote 成正式 tests（checkpoint-disabled-noise / context-compaction-retry / fs-write-json-escape-recovery / sys-exec-truncated-flag-off-by-reserve / policy-version-monotonic / json-pointer-array-index / glob-doublestar-zero-depth）。远端新增 tag archive/sync-local-workspace-20261202-20261203、archive/task-list-20261203。
- 18:44 三真相源 CAP 值：工作区=65536、镜像分支=65536、远端 main=1,048,576。本轮 A-17 改动（isReasoningOnlyTruncation）在工作区，远端 main 没有 a17 文件。
- ~~**阻塞点**：本地分支 rsi-pi-inkling-20261203 基于 e261d97，与远端 main 6f2243c 分叉~~ → **已解决**。
- 18:48 **用户选 1**：按远端 main 重做 A-17。备份全部 A-17 产物到 /workspace/a17-backup/ → stash → rebase 到 6f2243c 成功 → stash pop 无冲突 → 工作区同步新基线源码（CAP=1,048,576 无限词元）→ 在新基线上重放 A-17 修复（isReasoningOnlyTruncation + agent-loop 空正文独立分支），判据 8/8、typecheck 0、行数 1550/1550。
- 18:52 **A-17 双开复核完成**：重启 A/B 加载新基线，thinkingmachines/inkling-2-small 各产 5 finding；追调用方写真 8/8 裁决——2 条 P0/P1 驳回（计数有主循环递增 / 次数用尽诊断公共可达）、3 条观察/权衡，无新增真 bug。修复同步到镜像分支。**A-17 项完成，未推送**。
- 19:10 **P2 全 11 项确认完成**：远端已把它们 promote 成正式 tests，本机跑 11 文件/111 passed 全绿，无需重复推进。
- 19:15 **a121 完成**：promote 为 src 正式模块（166 行）+ guard 判据 15/15 + CI 入口；双开各 5 finding、写真 7/7（F-1/F-3/F-4 驳回、F-2 设计确认、F-5 落地无实效权衡）。修 1 处 CI 回归（A-16 判据文案绑定注释，恢复关键词同行）。
- 19:24 **a13×2 完成**：promote orchestration(168行)+resource-memory(141行) 到 src + guard 判据 13/13 + CI 入口；落地态暴露并修复 1 处 TS 严格模式缺陷（interruptThread current ??null）；双开各 5 finding、写真 8/8 全驳回，观察 running Set 死字段。CI 判据全通道 27 文件/186 passed 全绿。
- **进度**：P0(A-17)✅ P1 架构候选(a121/a13×2)✅ P2 历史判据(11)✅；A-14/15/16 内核早已落地。所有候选题推进完毕，全部在分支工作区，**未推送**（待用户统一推送指令）。
- 19:31 **最终全量验证**：283 文件 / 2702 passed / 2 failed / 1 skipped。2 条失败在 `tests/code-review/`（DFX 原子写入回滚、MergeService 写入失败回滚），**环境假失败**：当前 root(uid=0) 无视 `chmod 0444`，"写入失败"场景无法触发（实测 root 可写只读文件），得到"已合并"而非"已回滚"。这两条测试来自远端提交 dd72d50（code-review 模块），本轮改动文件清单无 code-review，**与本轮无关**。阻塞点：需在非 root 用户下复验这 2 条才能确认全绿。CI 判据通道不受影响（27/186 全绿）。
- 20:35 **2 条失败复验坐实**：非 root 用户 user(uid=1001)+node22 复跑 `dfx.validation.test.ts` + `merge.service.test.ts` → **2 文件/25 passed 全绿**。确证 root 无视 chmod 0444 的环境假失败，非代码缺陷，不改 tests/。
- 20:35 **a121/a13 接入真实调用点（D-52）**：① a121 新增 `monotonic-gate.ts` 装配层 + agent-loop 可选 hook（第194行 deps 字段 + 第1402行三元接线，零增行守 1549/1550）；② a13 新增 `orchestration-gate.ts` + task-decomposer.topoOrder 委托 assertDAG（边 [dep,k] + 环转 DecomposeError，204→192 行）；③ 新判据 `a121-a13-wiring.guard.candidate.ts` 11/11（按红线未入 CI，待授权 promote）；④ typecheck 0、写真探针 16/16、受影响测试 36/36、CI 判据 26/183、全量 2702 passed/2 环境假失败（零回归）；⑤ 双开复核受 `thinkingmachines/inkling-2-small` toolCalls=0 阻塞（3 次派单均未真调工具，替代模型不可用），按 D-51 先例以督导写真兜底。**全部产物在分支工作区，未推送**。
- 21:20 **【D-53 更正 D-52⑤】双开 toolCalls=0 真根因修复 + 双开真 finding 落地**：① **归因更正**——非模型问题（直连 NIM 流式/非流式均返回 tool_calls），真因是 `capabilitiesFor('nvidia').nativeTools=false` + `decide('native')` 短路返回静态快照 → `buildChatBody` 静默丢整个 tools（promptTokens 1318 佐证）；且 probe supported 后返回探测前快照。② **修复 A-52（channel-router 5 处）**：cached 用 `resolveCapabilities` 为唯一口径、supported `{...caps,nativeTools:true}`、unsupported `{...caps,nativeTools:false}`、`decide('native')` 强制 true（尊重显式意图+已知 unsupported 补 degradedReason）、`decide` supports/unsupported/cancelled 统一用 `probe.capabilities`；`shouldDegrade` 补参数名在前措辞（收紧 `\btools\b` 避免误伤 `tool_use_id`）。③ **修复 A-53（收敛误杀）**：`RunRecord.argsDigest` + 签名纳入参数指纹 + `digestToolArgs` 稳定序列化；219 行文件分段续读不再被判"无进展"提前终止。④ **实跑**：修复前同任务 0/1318，修复后 B(空表+native) 8 次工具/90537 tok、A(缓存行) 7 次/92481 tok；双开复核 v3 各自读完全文 219 行并交出真 finding（三处 P1 两端一致）。⑤ **判据**：a52 11/11、a53 6/6、wiring 11/11（候选合计 28/28，未入 CI 待授权）；CI 26/183、受影响 36/36、全量 2702 passed/2 环境假失败。⑥ **环境**：`SANDBOX_ROOT=/workspace/codelens-local-agent-workbench` 重启，源码可读，实例 A/B 存活。**全部产物在分支工作区，未推送**。
- 00:47 **【推送完成】用户指令「把改动的推送分支，名字是你」**：全部 28 个改动文件提交为 `8081507`，推送至分支（分支名取督导代号 CodeBuddy）。远端 HEAD 校验一致（8081507）；分支基于 6f2243c，领先 main 1 个提交、落后 2 个提交（远端 main 已到 eebf4a8，未合并，避免把同步链路的 2 个提交混入本分支）。
- 01:09 **【分支改名】用户指令「分支名改成 codebuddy 不带日期」**：本地 `git branch -m codebuddy`；因 git ref 命名空间冲突（`codebuddy` 与 `codebuddy/evolution-20261204` 不能并存），先删除旧远端 ref 再推送新分支。最终远端仅 `codebuddy` + `main`，HEAD 对齐 `2fec320`，tracking=`origin/codebuddy`。PR 入口：https://github.com/lizehao521/codelens-local-agent-workbench/pull/new/codebuddy
- 01:18 **【合并 trae-bot】用户指令「有个 trea 的分支拉取本地合并」**：`origin/trae-bot`（D1-D34 修复，86 文件 +4346/−371）与本地分支同一基线 6f2243c，重叠文件仅 `agent-loop.service.ts`；自动合并**零冲突**（对方把 resolveTrialTarget/selectFilesToSnapshot/selectCreatedFiles 抽到 `agent-loop.helpers.ts`，我方 monotonicGate 接线保留在 195/1360 行）。合并提交 `99b9cd9`。
- 01:20 **【合并后语义冲突修复】** CI 判据 `mcp-risk-conflicting-annotations` 1 条红：trae-bot D28 把 readOnly 工具从 low/none 改为 low/soft + `requiresFirstUseApproval`（annotations 是提示不是授权，声明只读仍可能删数据）。按新安全语义更新判据并补 adaptMcpTool 首次人审断言，6/6 复绿；提交 `05bd514`。
- 01:21 **【分支改名 wokebuddy】** 用户指令「分支改成 wokebuddy」：本地 `codebuddy` → `wokebuddy`，推送新远端分支并删除旧 `codebuddy`；远端现有 `main` / `trae-bot` / `wokebuddy`。
- 01:22 **【合并后验证】** typecheck 0；CI 判据 **26 文件/183 passed**；全量 **295 文件/2755 passed/2 failed/1 skipped**，2 条仍是 code-review 的 root 环境假失败（chmod 0444 对 uid=0 无效，此前已非 root 复验 25/25 全绿），**零回归**。
