# A-3.1 轮 · L3 双通道层双开审计闭环

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 本轮：L3 Agent 编排层第 1 部分——双通道。A 审 `channel-router.service.ts`（能力探测/通道选择/降级），B 审 `native-channel.ts`（原生 function calling 流处理）。L4 基础设施层（A-2.1/2.2/2.3）已全部完成并推送。

## 一、双开审计与督导独立探针裁决

A/B 各一次派单成功（done=true）。督导写真探针实测 `shouldDegrade` 正则 + 追调用方验证 finishReason 语义，与 A/B 自报交叉裁决：

| id | 缺陷 | 严重度 | 探针/调用方实证 | 裁决 |
|---|---|---|---|---|
| A31-A-3 | `shouldDegrade` 正则过度宽泛，`invalid tool_use_id`/`invalid function arguments`/`invalid tool configuration` 被误判为通道不支持 → native 错误降级 react | medium correctness | 探针实测 3 假阳性 | **采纳** |
| A31-A-1 | probe 成功/失败分支用纯静态 caps 覆盖缓存行的 contextWindow/toolChoiceValues，与 resolveCapabilities「探测行胜出」形成单向覆盖 | medium correctness | 代码逻辑确认 | **采纳** |
| A31-B-1 | 首 token 在 `tool_calls` 分支误标 'content'，纯工具调用回合首 token 延迟指标失真 | medium correctness | 代码确认 | **采纳** |
| A31-B-4 | INVALID_JSON 警告文案「已按失败回喂」但代码未回喂，承诺未发生的动作 | low quality | 源码确认 | **采纳** |
| A31-A-2 | failed 缓存写了不读（缓存检查只认 supported/unsupported），每次重探 | low | failed 不缓存为 unsupported 是设计（网络抖动要重试），upsert 仅存 notes | 驳回（设计取舍） |
| A31-A-4 | cancelled 分支用 static caps 而非合并 caps | low | 取消路径罕见，影响可观测性 | 驳回（观察项） |
| A31-A-5 | shouldDegrade 正则数组每次重建 | low quality | 微优化 | 驳回（quality nit） |
| A31-B-2 | MISSING_ID 随机 id 回喂可能致上游 400 | low | normalizer 已保留 MISSING_ID 标记 + 随机 id 是异常兜底，改动风险高且 B 未追调用方验证 | 降级观察 |
| A31-B-3 | finishReason='stop'+tool_calls 会吞工具调用 | — | **误报**：追调用方 agent-loop L674 确认工具执行只看 `turn.toolCalls.length===0`，与 finishReason 无关 | 驳回 |
| A31-B-5 | 流中断 usage 归零 | low | 事件类型无 usage 增量字段，无法改善 | 驳回 |
| A31-B-6 | reasoning/delta 无长度上限 OOM | low | output-budget 职责边界，单文件无法定论 | 驳回（观察） |

## 二、TDD 判据与修复

- 判据 `candidates/a31-dual-channel.candidate.ts`：3 项（A-3 假阳性 + B-4 文案 + 1 回归真降级）。
- 修复前红基线：**2 FAIL + 1 PASS**；修复后：**3/3 绿**。
- 修复（2 源码，红线 `tests/` 零改动）：
  - `channel-router.service.ts`：shouldDegrade 正则收紧为明确的能力否定/tools 参数拒绝信号（排除 tool_use_id/参数错误/timeout）；probe 的 caps 来源改 `resolveCapabilities`（合并缓存行）避免单向覆盖。
  - `native-channel.ts`：tool_calls 分支不再误触发首 token 回调；INVALID_JSON 文案改为「已标记 parseError 交由上层处理」。
- 验证：typecheck 通过；相关测试 42/42 绿（provider-probe / cancel-signal / agent-loop-split / context-manager，覆盖探测/取消/循环拆分/上下文）。

## 三、验收与红线

- **全量验收**：Node 22.23.5 + GOROOT=/opt/go1.25 环境，结果见 `a31-acceptance.log`。
- **红线核对**：仅改 2 源码；`tests/`、账本、tasks.json、CI 基线/尺子零改动。两文件均 <300 行。

## 四、进度

- ✅ A-3.1 双通道层双开审计 + 督导探针裁决 + 修复 + TDD 判据 + 复验
- ⬜ 推送仓库（闭环收尾）
- ⬜ L3 剩余 4 部分：AgentLoop / ToolRegistry / ToolExecutor / ContextManager
- ⬜ L2 API 代理层 → L1 表现层

> 待决问题见 `codelens-decisions-log.md`。新判据留 `candidates/`，未 promote（D-03）。
