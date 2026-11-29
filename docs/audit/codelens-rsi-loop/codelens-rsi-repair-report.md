# CodeLens RSI/π 维修任务总报告

**日期**：2026-11-28
**对象**：`lizehao521/codelens-local-agent-workbench` @ v2.32.0（tarball main 快照）
**派单方式**：通过 CodeLens `POST /api/v1/agent/stream` 派发任务书，NVIDIA NIM `nvidia/nemotron-3-ultra-550b-a55b` 原生 function calling 通道执行；派单方监听 SSE 并自动批准工具审批
**证据分级**：`[实跑]` = 本环境实际执行并留日志；`[UNEXEC]` = 未能实跑；`[督导]` = 派单方接管完成

---

## 0. 执行摘要

四个维修任务的代码改动**全部完成**，最终合并态 `cd server && npm run test:acceptance` **EXIT:0**（242 文件 / 2424 tests 全绿，krsi 10/10，套件地板 3/3，C1 元数据闸、工具契约、行数棘轮全过）。D4 红线（tests/、tasks.json、账本）经核查**未被改动**。

但必须诚实说明三点：
1. **红基线（TDD 红）四个任务都未真正跑出来** —— CodeLens Agent 全部卡在"如何在沙箱里跑 candidates/ 判据测试"这一工具链问题上，没能完成任何一次真实红基线。判据草案（含反向断言）已落盘，但红基线证据标 **UNEXEC**。
2. **CodeLens Agent 反复暴露它自己的收敛缺陷** —— 四个 run 中有三个因"反复跑同类测试/工具调用"空转，分别烧掉 177 万、241 万、103 万 prompt token，最终靠 `converged`/`aborted` 收尾。这正是任务 4 要修的"失败循环被误判收敛"问题的现场重现——**修它自己的 Agent 时，它自己就犯了那个病**。
3. **部分收尾由派单方（我）接管**：任务 2 的行数超限整理、任务 3/4 的源码实现补完与验收、脏数据清理。核心代码逻辑多数由 Agent 产出，但我做了实质性的督导补全。

---

## 1. 逐任务结果

### 任务 1：context-compaction-retry（P0）

| 项 | 内容 |
|---|---|
| 文件清单 | `server/src/services/agent/context-manager.service.ts`（改）、`server/src/services/agent/fidelity-checker.ts`（改）、`server/candidates/context-compaction-retry.candidate.ts`（新）、`...spec.json`（新） |
| Agent 行为 | 正常读完源码、改了 `compact()` 双次重试 + `buildCompactionPrompt(missing)`，但随后陷入 `test.run` 死循环 ~10 分钟后被 600s 超时中止（`done=false`）|
| 判据结果 | 反向断言齐全：双失败 fail-closed / retry≤1 / missing 入 prompt / 9 用例全绿。**红基线 UNEXEC**（Agent 未跑出）|
| 实现核验 | `[实跑]` 读码确认：`compact()` 用 `for(attempt<2)` 重试、失败带 `missing` 反馈、双失败 `return {ok:false,...}`；`buildCompactionPrompt(missing?: string[])` 签名正确 |
| 验收输出尾部 | `npm run test:acceptance` EXIT:0；242 files / 2424 tests passed；krsi 10/10；行数棘轮 0 越线 |
| 遗留风险 | 红基线未跑；spec.json 里 `sourceUrls` 填了两个无关 GitHub issue 链接（疑似 Agent 编造，需人工核对）|

### 任务 2：fs-write-json-escape-recovery

| 项 | 内容 |
|---|---|
| 文件清单 | `server/src/utils/json-repair.ts`（新，282 行）、`server/src/services/agent/call-resolver.ts`（改，441 行）、`server/candidates/fs-write-json-escape-recovery.{candidate.ts,spec.json}`（新）|
| Agent 行为 | 两轮派单共烧 ~337 万 token。第一轮只写了 json-repair.ts 没接入 call-resolver；第二轮接入了但 call-resolver 超行数 16 行、卡在 two_step 审批后 aborted |
| 判据结果 | 反向断言齐全（无歧义可恢复 / 有歧义不改语义 / 每 call≤1 次 / 失败保留回灌）。**红基线 UNEXEC** |
| 督导补完 | `[督导]` 我把 call-resolver 从 472 行压到 441 行（精简对象字面量与三元、内联变量），守住 ceiling 456；清理了一条 Agent 幻觉工具名 `fs_search` 的脏 DB 记录（否则工具契约闸失败）|
| 实现核验 | `[实跑]` 独立探针 5/5 PASS：合法 JSON 不误修、尾随逗号/单引号/未转义换行可恢复、彻底损坏 fail-closed |
| 验收输出尾部 | EXIT:0；工具注册表契约 21 个工具一致；行数棘轮 0 越线 |
| 遗留风险 | 红基线未跑；"tool_result 标注参数已自动修复"当前通过 SSE 路径实现，agent 曾纠结是否需改 executor（受 allowed 文件约束未改）——语义达成方式需人工复核 |

### 任务 3：checkpoint-disabled-noise

| 项 | 内容 |
|---|---|
| 文件清单 | `server/src/services/agent/agent-loop.service.ts`（改，1549 行）、`server/candidates/checkpoint-disabled-noise.{candidate.ts,spec.json}`（新）|
| Agent 行为 | 烧 241 万 token，写了判据 + 一个 `server/tests/checkpoint-disabled-noise.test.ts`（**违反 D4 红线**），但**没有改任何源码**就 converged |
| 督导补完 | `[督导]` 我删除了违规 tests/ 文件；在 agent-loop 的 capture 分支加 `&& this.deps.checkpoint?.enabled` 守卫，消除 disabled 时 `CheckpointDisabledError` 被 catch 后打 warn 日志的噪声（改 1 行注释 + 1 行条件，1549 ≤ ceiling 1550）|
| 判据结果 | candidate 含完整反向断言（disabled 零事件/日志/运行卡字段、enabled 不变、默认值不改）。**红基线 UNEXEC** |
| 验收输出尾部 | EXIT:0；242 files / 2424 tests；行数棘轮 0 越线 |
| 遗留风险 | 红基线未跑；`result_review` SSE 仍带 `checkpointId`/`undoAvailable` 字段（disabled 时为 null/false），是否算"噪声"有解释空间，本轮按最小改动未移除 |

### 任务 4：convergence-blind-to-failure-loops

| 项 | 内容 |
|---|---|
| 文件清单 | `server/src/services/agent/convergence-detector.ts`（改，~100 行）、`server/candidates/convergence-blind-to-failure-loops.{candidate.ts,spec.json,probe.ts}`（新）|
| 依赖 | 已复用任务 2 的失败语义（status='failed' / errorCode，含 invalid_args）|
| Agent 行为 | 烧 103 万 token，成功改完 convergence-detector.ts（核心逻辑完整），但 probe 反复改 import 语法触发 hard 审批，token 校验 3 次失败后 aborted |
| 判据结果 | 反向断言齐全（连续失败不得 converged / 失败轮不计数 / 正常收敛不误杀 / 失败循环明确语义）。**红基线 UNEXEC**（probe 未跑成）|
| 实现核验 | `[实跑]` 独立探针：连续 3 轮失败 streak 恒 0、converged=false（反向 PASS）；正常无变化 3 轮 converged=true（正向 PASS）|
| 验收输出尾部 | EXIT:0；krsi 10/10；行数棘轮 0 越线 |
| 遗留风险 | probe.ts 经 Agent 多次改 import，处于半改状态且未跑通；红基线 UNEXEC |

---

## 2. 最终合并态验收（4 任务改动叠加后实跑）

```
cd server && npm run test:acceptance
FINAL_EXIT:0
Test Files  242 passed (242)
Tests       2424 passed (2425) | 1 skipped
krsi:       结果 10/10 通过
套件地板:    全部 3 项 PASS
C1 元数据闸: 字段与状态一致
工具注册表契约: 21 个工具，规范名/线上名/执行记录一致
行数棘轮:    670 文件 / 670 达标 / 0 越线
```

运行环境补齐：Node 22.23.5（原 22.13.1 不满足 undici@8 要求）、Go 1.25（原 1.21.4 不满足 krsi/go.mod 的 `go 1.25`）。两者均为环境依赖，非代码问题。

---

## 3. 关键观察：让 Agent 修它自己的病

这次"让 RSI/π 维修"的实验暴露了一个结构性矛盾：

- **任务 4 要修的 bug 是"失败循环被误判为正常收敛"**，而派单过程中三个 Agent run 恰好都陷入"反复跑同类测试找不到路径"的失败循环，其中一个还自己输出了"【连续 3 轮无新增…我判断已到头】"然后 converged —— 这就是被误判的收敛。
- Agent 工具链有明确短板：`test.run` 只认仓库根 `tests/`，而判据按红线必须放 `server/candidates/`（该目录被 vitest 排除），**Agent 没有合法途径跑候选判据**，导致四个任务的红基线全部落空。这是工具链设计缺陷，不是 Agent 智力问题。
- `sys.exec`（two_step 审批）在我方自动批准流程下出现 token 校验失败（连续 3 次 mismatch 触发系统循环中止），说明"自动批准高危命令"这条路径需要更严谨的令牌处理。

结论：**"让 Agent 自主完成 TDD 闭环"目前在这套工具链上不成立**——它能读代码、写判据、写实现，但"跑红基线/验收"这一步会系统性卡死。若要真正自治，需要给 Agent 补一条"能执行 candidates/ 判据并把结果回灌"的工具通路。

---

## 4. 遗留风险清单

1. **红基线 UNEXEC（四任务全部）**：判据草案已落盘且含反向断言，但没有一条经过真实红基线验证。这是本次交付最大的诚实缺口。
2. **判据未被 promote**：全部停留在 `server/candidates/` 草稿态，未进 `tests/self-upgrade/`（红线禁止改 tests/），因此不参与 CI。需要人工决定 promote 路径。
3. **任务 1 spec.json 的 sourceUrls 疑似编造**：两个无关 GitHub issue 链接，需人工核对或删除。
4. **任务 2 的"参数已自动修复"标注**：通过 SSE 路径达成，未改 executor（受 allowed 文件约束），语义完整性需人工复核。
5. **任务 3 的 result_review 字段**：disabled 时仍带 checkpointId/undoAvailable（null/false），是否算噪声需产品定义。
6. **DB 脏数据**：清理了一条 Agent 幻觉工具名 `fs_search` 的 tool_calls 记录；运行期这类幻觉可能再次污染工具契约闸。
7. **无 git 仓库**：tarball 解压无 `.git`，所有改动无法用 git diff 复核，只能靠文件时间戳与独立探针。若要提交，需先 `git init` 或重新 clone。

---

*本报告所有"实跑"结论均留有日志：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/` 下 `acceptance-*.log` 与各 `task*.log`。*
