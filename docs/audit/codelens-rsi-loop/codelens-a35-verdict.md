# A-3.5 裁决报告 · L3 AgentLoop 核心（L3 收官）

> 轮次：A-3.5（架构分层自底向上，L3 Agent 编排层最后一轮）
> 目标：`server/src/services/agent/agent-loop.service.ts`（1548 行，收尾/记账/纯函数/主循环控制流）
> 模式：A/B 双开零工具派单 → 督导写真探针 + 追调用方裁决 → TDD 判据（红基线）→ 修复 → 复验 → 全量验收 → 推送

## 一、双开派单（零工具模式，均一次成功）

| 实例 | 端口 | 目标 | finishReason | toolCalls | 结论 |
|---|---|---|---|---|---|
| A（建设者） | 8080 | 纯函数 resolveTrialTarget / selectCreatedFiles / 主循环 | stop | 0 | 3 条 finding（A-1/A-2/A-3） |
| B（审判者） | 8081 | 收尾/记账/中止/错误路径 | stop | 0 | 5 条 finding（B-1~B-5） |

两实例 toolCalls=0，零工具派单模式（D-09）稳定。

## 二、督导裁决（追调用方 + 写真探针）

### ✅ A35-A-2 —— selectCreatedFiles 漏掉 overwrite/append 新建文件

- **现象**：`fs.write` 的 `overwrite`/`append` 对「不存在的路径」也会创建文件（`fs-write.tool.ts` 的 `writeFile`/`appendFile` 在缺失时新建），但 `selectCreatedFiles` 只认 `operation === 'create'`。
- **追调用方确认**：`createdFiles` 是 `checkpoint.captureAfter` 的「新文件补偿白名单」（agent-loop.service.ts:776/810 → checkpoint.service.ts:804）。漏掉的路径在执行后补记录时被跳过 → 该文件在**审计 / 续跑校验 / 撤销**里全部隐形。
- **写真探针红基线**：`A35-A-2`/`A35-A-2b` 断言 overwrite/append 路径进 createdFiles。修复前 **2 FAIL + 5 PASS**。
- **修复**：`selectCreatedFiles` 纳入 `create/overwrite/append` 三种「可能新建」operation。覆盖已有文件的 overwrite/append 不会误记为新增——因为 `captureAfter` 有「执行后确实存在 && 不在 before manifest」二次判定兜底。
- **复验**：7/7 全绿。

### ✅ A35-B-2 —— 抛错时 traceStatus 残留 'ok'，endTrace 记假成功

- **现象**：`traceStatus` 初值 'ok'，只在 `runLoop` 正常返回后才回写 `runStatus.value`。任何在 runLoop 完成前抛出的错误（probe 非取消错误、prepareRun、消息落库等）直接冒泡到 `finally`，`traceStatus` 仍是 'ok' → `finalizeRun` 里 `endTrace(traceId, 'ok')` 记成假成功轨迹。
- **追调用方确认**：全文件仅 `finalizeRun` 一处调用 `endTrace`（:702）；`endTrace` 先到先得，此处是唯一出口。
- **修复**：`traceStatus` 初值改悲观 'error'，`runStatus` 初值显式 'ok'。只有 `runLoop` 完整跑完才 `traceStatus = runStatus.value` 翻成 ok；抛错路径保持 error 如实收尾。
- **副作用说明**：用户主动中止（finishCancelled → return → finally）现在也记 trace=error 而非 ok。中止本就不是成功完成，记 error 属合理语义（RunState 侧另有独立的 'aborted' 状态，不受影响）。全量验收确认无既存测试断言中止 trace=ok。

### ❌ 驳回（追调用方后不成立）

| 编号 | finding | 裁决依据 |
|---|---|---|
| A-1 | resolveTrialTarget 丢弃请求 customBaseUrl 违反注释规则3 | **行为正确、注释陈旧**：追 `resolveBaseUrl(provider, undefined)` 对非 custom provider 返回锁定 provider 的默认端点——服务端 Key 只发往锁定 provider 默认端点，正是「Key 绝不发往用户任意地址」的 fail-closed 目标。若按注释回退到 req.customBaseUrl 反而放宽外发面。→ D-13 观察，不改行为 |
| A-3 | iteration 递增致计数虚高 | checkTermination 经测试钉死不判 iteration（loop-budget.test.ts 明确「iteration is not a stopping condition」），虚高仅影响 meta 显示 → D-14 观察 |
| B-1 | resume 找不到 call_id 静默当新任务 | 上游 schema 只校验非空字符串（agent.schema.ts:40），运行期静默属 best-effort 设计；加报错会改变 resume 契约 → D-14 观察 |
| B-3 | finish/finalizeRun 双释放 | **误报**：追调用方确认 `abortRegistry.release` 幂等（`if (!entry) return`），`finish` 与 `finalizeRun` 的清理重叠无害 |
| B-4 | onAbort 监听器未移除 | cancel 每次 run 新建（非跨 session 复用），且用 `{once:true}`，无累积 → D-14 观察 |
| B-5 | usage 欠记账 | fallbackBudget 仅用于限流非计费，欠记可接受（confidence low）→ D-14 观察 |

## 三、TDD 判据

- `server/candidates/a35-agentloop-created-files.candidate.ts`：7 项（A35-A-2/A-2b 红基线 + 5 回归：create/非创建操作/非 fs.write/空 path/snapshot）。
- 红基线 2 FAIL + 5 PASS → 修复后 **7/7 PASS**。
- 判据留 `candidates/`，未 promote 到 CI（红线保持）。

## 四、行数棘轮约束（本轮重点）

- `agent-loop.service.ts` 基线 1548 行、ceiling **1550 且零余量**（project-instructions.test.ts 明确「行数不得增长」）。
- 两处修复初版 +13 行（1561）触发棘轮失败；压缩注释 + 合并标记后压回 **1550/1550**（`split('\n').length` 口径），未改 `scripts/file-size-baseline.json`（尺子零改动）。
- 参照 A-3.4 同样的棘轮教训：宁可压缩实现，不动尺子。

## 五、全量验收（EXIT=0）

- 242 测试文件 / 2423 passed / 1 skipped
- krsi 对抗一致性 10/10、套件地板 3/3、工具契约 21、行数棘轮 670 文件 0 越线
- typecheck 通过；红线 `tests/`、账本、tasks.json、CI 基线/尺子零改动

## 六、推送

- commit：`fix(audit-a3.5): AgentLoop 核心新文件补偿 + trace 收尾修复 + 判据（L3 收官）`
- 仅含 2 文件：`agent-loop.service.ts` + `a35-agentloop-created-files.candidate.ts`

## 七、待决问题

- D-13（resolveTrialTarget 注释陈旧）、D-14（iteration/resume/监听器/usage 观察）
- 存量：D-02/D-03/D-04/D-07

> L3 Agent 编排层至此 5/5 全部完成。下一轮起进入 **L2 API 代理层**（路由四段 / 中间件链）。
