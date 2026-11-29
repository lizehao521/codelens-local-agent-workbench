# A-3.2 轮 · L3 调用解析/上下文层审计闭环（督导兜底裁决）

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 本轮：L3 Agent 编排层第 2 部分——A 目标 `call-resolver.ts`（工具调用解析），B 目标 `context-manager.service.ts`（上下文管理）。

## 一、双开缺席与督导兜底

**A/B 双开各 2 次派单全部撞上游 429**（A: 6+2 toolcalls 后中断；B: 9 toolcalls 后中断），两把 key 被严重限流，均未产出结论（done=false，delta 为空）。按「遇决定问题先记录、继续推进」：
- 记入决定问题 D-08（并升级 D-02 key 轮换建议）；
- 本轮改由**督导独立探针 + 督导静态自审**替代双开裁决，如实记录 A/B 缺席（不伪装成双开成功）；
- 继续 TDD 判据→修复→验收→推送闭环。

## 二、督导独立裁决

### 探针实证（context-manager）
| id | 缺陷 | 裁决 |
|---|---|---|
| A32-C-2 | `rowsToUpstreamMessages` 对 assistant 行 `tool_calls_json` 直接 `JSON.parse`，畸形数据（DB 外部篡改/旧版本残留）抛错崩溃整个 buildView | **采纳**（low defensive，加 try-catch） |
| A32-C-1 | role='tool' 但 `tool_call_id` 为空时仍输出无 id 的 tool 消息 → 上游 OpenAI 400（督导初判） | **驳回**：全量验收抓到 `src/services/agent/context-manager.service.test.ts` 明确断言「omits empty tool_call_id」——省略是既有契约，孤儿行由上层过滤。督导补占位 id 的改法破坏该契约，已撤回。此例印证「改完必跑回归」，也说明督导探针的理论推断需让位于既有测试明示的设计意图。 |
| C-3（回归）| 正常 assistant+tool 配对 | 正常，保留为回归保护 |

### 静态自审（call-resolver，440 行）
督导逐段审完 `resolve` 全部前置分支：
- INVALID_JSON 修复/repairJson 强转数组 → 后果是工具 schema 拒绝走 invalid_args 合成失败，**不会执行错误工具**，低危，不修。
- 幻觉工具名/禁用/安全拒绝/断路器/网关拒绝：每条都完整落审计行 + SSE tool_call + SSE tool_result + feedback + continue，**无静默丢失路径**。
- `mcpConnected: false` 硬编码：经查 MCP 工具 `enabled: () => manager.isConnected(serverId)` 忽略 ctx 参数，该字段为遗留无实际影响，**排除**。
- `grantTarget` 路径授权：拒绝相对路径与 `..` 穿越，sys.exec 用 cwd、其余用 path/父目录，逻辑严谨。
- **结论：call-resolver 未发现值得改动的高价值确证缺陷**，遵守「宁缺毋滥」不强改。

## 三、TDD 判据与修复

- 判据 `candidates/a32-context-resilience.candidate.ts`：4 项（C-2 红基线 + C-1 契约回归 + 2 回归保护）。
- 首轮红基线：2 FAIL（C-1/C-2）+ 2 PASS；C-1 撤回后：**4/4 绿**。
- 修复（仅 1 源码 `context-manager.service.ts`，红线 `tests/` 零改动）：
  - tool_calls_json 解析加 try-catch，畸形时丢弃片段保留文本（C-2）。
  - C-1 补占位 id 的改法被全量验收的既存测试否决，已撤回，保持原省略契约。
- 验证：现有 context-manager.test.ts 12/12 + 源码内 context-manager.service.test.ts 9/9 绿；typecheck 通过；全量验收见下。

## 四、验收与红线

- **全量验收**：Node 22.23.5 + GOROOT=/opt/go1.25，结果见 `a32-acceptance.log`。
- **红线核对**：仅改 1 源码；`tests/`、账本、tasks.json、CI 基线/尺子零改动。文件 <300 行。

## 五、进度

- ✅ A-3.2 督导兜底审计 + 修复 + TDD 判据 + 复验
- ⬜ 推送仓库（闭环收尾）
- L3 已完成：双通道（A-3.1）、调用解析/上下文（A-3.2，督导兜底）；剩余 AgentLoop / ToolRegistry / ToolExecutor
- ⬜ L2 API 代理层 → L1 表现层

> **重要提醒**：A/B 双开已连续一轮完全缺席（429）。在 key 轮换（D-02）前，后续轮次可能无法维持真正的双开对抗，督导将继续以探针+静态自审兜底并如实标注。
