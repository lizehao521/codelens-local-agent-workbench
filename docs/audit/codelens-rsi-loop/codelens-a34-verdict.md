# A-3.4 裁决报告 · L3 ToolExecutor 执行体

> 轮次：A-3.4（架构分层自底向上审计，L3 最后一轮的执行体部分）
> 目标：`server/src/services/tools/executor.service.ts`（审批闸 → 运行/超时/中止 → 有界重试 → 截断归档 → 审计落账 → tool_result SSE）
> 模式：A/B 双开零工具派单 → 督导写真探针 + 追调用方裁决 → TDD 判据（红基线）→ 修复 → 复验 → 全量验收 → 推送

## 一、双开派单（零工具模式，均一次成功）

| 实例 | 端口 | key | 目标 | finishReason | toolCalls | 结论 |
|---|---|---|---|---|---|---|
| A（建设者） | 8080 | key-A | 审批闸/修订路径/批次回滚 | stop（max_tokens 截断） | 0 | 3 条 finding（A-1/A-2/A-3） |
| B（审判者） | 8081 | key-B | 运行/超时/中止/重试/记账 | stop | 0 | 5 条 finding（B-1~B-5） |

两实例 toolCalls=0，零工具派单模式（D-09）再次验证有效，未撞 429。

## 二、督导裁决（追调用方 + 写真探针）

### ✅ 采纳修复：A34-B-1 —— 中止退化为等超时 + 误判可重试

- **现象**：`runHandler` 的 `aborted` Promise 只在**构造时**读一次 `outerSignal.aborted`，之后**不监听** abort 事件。对不响应 `ctx.signal` 的 handler（忽略 AbortSignal 的第三方库 / CPU 密集循环），用户点停止后：
  1. `Promise.race([handler, timeout, aborted])` 的 `aborted` 腿永远 pending；
  2. 只能等 `definition.timeoutMs`（http 工具 30s）由 `timeout` 腿结算；
  3. catch 里 `message === 'TOOL_TIMEOUT'` 优先命中 → 判为 `retryable: true` 的 timeout；
  4. `runAndRecord` 据此**自动重试一次**——已被用户中止的任务反而再跑一遍。
- **写真探针红基线**：`A34-B-1` 断言「中止后 errorKind=internal(TOOL_ABORTED) 且耗时 < 120ms」。修复前实测 **210ms / errorKind=timeout → FAIL**（1 FAIL + 3 回归 PASS）。
- **追调用方确认**：`ctx.signal` 来自 `forwardAbort` 控制的 controller；原实现只有 `controller.abort()` 到达 handler，中止事件的「结算」语义未落到 race。
- **修复**：把 `rejectAborted` 提升为闭包变量，`forwardAbort` 单监听器同时 `controller.abort()` + `rejectAborted(new Error('ABORTED'))`。一个监听器两用，`finally` 里原有 `removeEventListener('abort', forwardAbort)` 一并清理，无泄漏。
- **复验**：4/4 全绿；中止耗时 **210ms → 24ms**，errorKind 正确落 `internal`。
- **红线**：修后文件 747 行（原 749 行），**低于**行数棘轮上限 751——第一版修复多 11 行触发棘轮失败后，压缩为单监听器方案，未改 `scripts/file-size-baseline.json`（尺子零改动）。

### ❌ 驳回（追调用方后不成立）

| 编号 | A/B finding | 裁决依据 |
|---|---|---|
| B-2 | recordFailure 与 recordSuccess 序列化不一致、undefined data 致 sha256=null | **误报**：`serializeToolData(data)` 的实现就是 `data === undefined ? '' : JSON.stringify(data)`，与 recordFailure 完全等价；sha256Of('') 返回 null 是「无 payload 无可校验」的设计语义 |
| A-2 | revised_direct 传 undefined effect 绕过 reviewIrreversible 闸 | **不成立**：追调用方确认 `runAndRecord` 的 `effect` 参数在函数体内从未读取，传 undefined/effect 无行为差；「审批成功路径跳过 AI 复核」属架构语义选择，无实证危害 → 记 D-10 待用户决定，不扩大改动面（参照 A-3.2 C-1 教训） |
| A-1 | latestPendingByCallId 取最早 pending 而非最新 | **当前不可触发**：修订路径先 `markFinished(old, skipped)` 再 insert 新行，同一 callId 通常仅一条 pending；命名与实现不符记为代码味道 → D-11 观察，不动 |
| B-3 | truncated 用字符长度、bytes 用 utf8，多字节字符不归档 | 设计权衡（inline 预览按字符预算），非 correctness 红线 → D-12 观察 |
| B-4 | mcpSafe 信任 idempotent 声明，幂等写工具可能被重试 | 契约问题（idempotent 由 adapter 声明），medium → D-12 观察 |
| B-5 | durationMs 含重试时间语义模糊 | 监控/命名问题，P2 → D-12 观察 |
| A-3 | executeBatch 未捕获 executeOne 抛异常致回滚不执行 | A 输出被 max_tokens 截断、evidence 不完整；本轮不据半条 finding 改并发回滚语义 → 留待后续 AgentLoop/批次专门轮次复核 |

## 三、TDD 判据

- `server/candidates/a34-executor-abort.candidate.ts`：4 项（A34-B-1 红基线 + 3 回归：响应 signal 的中止、真实超时、成功路径落账）。
- 红基线 1 FAIL + 3 PASS → 修复后 4/4 PASS。
- 判据留 `candidates/`，**未** promote 到 CI（红线保持）。

## 四、全量验收（EXIT=0）

- 242 测试文件 / **2423 passed** / 1 skipped
- krsi 对抗一致性 **10/10**
- 套件地板 3/3、工具契约 21、行数棘轮 670 文件 0 越线
- typecheck 通过；红线 `tests/`、账本、tasks.json、CI 基线/尺子**零改动**
- 首次验收曾因第一版修复 +11 行触发行数棘轮失败（760>751），压缩实现后复验 EXIT=0，未动尺子。

## 五、推送

- commit：`c02a2bd fix(audit-a3.4): ToolExecutor 中止竞态修复 + 判据（L3 执行体）`
- 远端 HEAD：`c02a2bde0e1914072b7610256e021dae126ec7eb`（第一次 push SSH 连接被断，第二次重试成功）
- 仅含 2 文件：`executor.service.ts` + `a34-executor-abort.candidate.ts`

## 六、待决问题（详见 codelens-decisions-log.md）

- D-10：审批成功路径是否应叠加 AI 不可逆复核（架构决定）
- D-11：latestPendingByCallId 命名/并发修订唯一约束（观察）
- D-12：字符 vs 字节归档预算、mcp 幂等重试契约、durationMs 语义（观察）
- D-02/D-03/D-04/D-07：存量待决（key 轮换、判据 promote、两处锁协议排期）
