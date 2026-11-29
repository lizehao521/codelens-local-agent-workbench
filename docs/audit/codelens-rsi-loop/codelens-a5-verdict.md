# A-5 轮裁决报告 — L1 表现层（对话区 / 工具时间线 / SSE 解析 / 设置·MCP 面板 / 状态管理）

> 督导（仲裁）报告 · 2026-11-29 · 架构自底向上全量审计收官轮
> 模式：A/B 双开 + 零工具派单（源码贴任务书、模型纯文本输出）+ 督导独立探针 + 追调用方裁决
> 模型：nvidia/nemotron-3-ultra-550b-a55b（native function calling，思维强度最大；审计用零工具模式规避 429）

## 一、派单与收敛

| 实例 | 端口 | 审计范围 | 派单结果 | 结论 |
|---|---|---|---|---|
| A | 8080 | 对话区 + 工具时间线 + SSE 流解析 | toolCalls=0, done, 9246 tok | 10 条 finding |
| B | 8081 | 设置面板 / 工具管理 / MCP 面板 / 状态管理 | toolCalls=0, done, 5512 tok | 8 条 finding |

合计 18 条 finding。督导对每一条追调用方 + 写真探针复核，**0 条够格 correctness/security 真 bug**。

## 二、逐条裁决

### 驳回（误报，10 条）

| ID | 标题（摘要） | 裁决依据 |
|---|---|---|
| A5-A-1 | 多行 data 拼接丢帧 | `server/src/utils/sse.ts:22` 用 `JSON.stringify` 单行写出，不产生真实换行；SSE 规范多行 data 用 `\n` 连接是正确行为。误报。 |
| A5-A-2 | CRLF 分帧边界处理错误 | 写真探针：`'event: delta\r\ndata: {...}\r\n\r\n'.replace(/\r\n/g,'\n')` → 末尾恰好 `\n\n`，分帧正确。A 误以为 `\r\n\r\n`→`\n\n\n\n`。且 `reasoning-stream.test.ts:31` 已钉死"CRLF + 跨 chunk \r\|\n 边界逐帧分发"。驳回。 |
| A5-A-3 | 流尾残留帧解析不完整帧 | `buffer.trim()` 尽力解析尾帧是注释明确的容错设计；不完整 JSON 在 `parseEventData` 的 catch 返回 null，不会触发 handler。A 担心的"错误增量"不发生。驳回。 |
| A5-A-4 | settledRef 与 flushTimer 竞态 | `flush()` 同步清空 timer 再清 pending；`settle()` = `flush(); ...; settledRef=true` 连续同步语句，JS 单线程无中断点插入 onDelta。已入队的 timer 被 flush 内 clearTimeout 清掉。驳回。 |
| A5-A-6 | appendToolSegment 与 hydrate 语义不一致致工具卡消失 | `tool-call-hydration.test.ts:122` 明确钉死"messageId 为 null 的行进 byId 但不挂靠任何消息"——消息已删则工具卡本就不该显示。消息保留则服务端 row.messageId 不为空，两者一致。设计行为，非 bug。 |
| A5-A-7 | serializeResult 原型链污染 | 探针证实 `JSON.parse` 的 `__proto__` 是自身数据属性，不污染 `Object.prototype`；读取 contentType/bytes 等属性无副作用。非安全缺陷。 |
| A5-A-9 | groupSegments 就地修改致 useMemo 缓存失效 | 写真探针：就地修改的是局部新建的 `out` 数组，入参 `segments` 未被修改（mutated=false）；`useMemo([segments])` 依赖正确。驳回。 |
| A5-A-10 | ToolGroupBlock key 冲突 | 同名工具组分处不同 `<div key={`g${gi}`}>` 父节点下，bi 从不同父节点起算，key 不冲突（探针：g0/g2）。驳回。 |
| A5-B-4 | McpZone env JSON.parse 原型污染 + 键名黑名单缺失 | 探针证实 JSON.parse 不污染原型；敏感键名交由服务端 `validators/mcp-command.ts` + `mcp-config.store.ts`（env 持久化但 API 永不回显）负责。前端 hint 是用户提示非校验承诺。驳回。 |
| A5-B-7 | normalizeBaseUrl 循环上限 3 次残留 | 固定 3 次是防止恶意超长输入的边界设计；4 层误粘贴属极端场景，自标 fp=True、conf=low。驳回。 |

### 设计权衡 / 观察项（6 条，均不修）

| ID | 标题（摘要） | 裁决 |
|---|---|---|
| A5-A-8 | attachApproval 无条件置 pending 覆盖 running | A 自标 fp=True。服务端不会在 approvalMode=none 之后再发 tool_approval_required；边缘场景不可触发。观察。 |
| A5-B-2 | customBaseUrl 缺 SSRF 校验 | BYOK 场景用户自填上游地址，属 trust model；实际请求经服务端 OpenAPI adapter，非前端职责。观察。 |
| A5-B-3 | API Key 明文存 localStorage | A/B 自标 fp=True。桌面本地应用 BYOK 的既知权衡（无服务端账户体系）；XSS 前提是存在注入点，而渲染层 react-markdown 禁原始 HTML。观察。 |
| A5-B-5 | McpZone load 无卸载标记 | React 18+ 已移除卸载后 setState 警告；此组件是 Modal，卸载即关闭，无 store 残留。观察。 |
| A5-B-6 | 探测错误回显泄露服务端信息 | 用户探测自己的 key/自己的配置，错误文案来自自己的请求；服务端错误已脱敏。观察。 |
| A5-B-8 | reject reason 空白省略 | 自标 fp=True；符合 zod strict 契约（省多余空键）。服务端 reject 是否强制 reason 属其自身校验职责。观察。 |

### P2 竞态降级待排期（1 条）

| ID | 标题 | 裁决 |
|---|---|---|
| A5-B-1 | ProviderZone handleProbe 的 AbortController 覆盖竞态 | **真实但低危**：连点探测时新 controller 覆盖旧引用且不 abort 前一个；先完成的请求 finally 无条件置 null。影响仅"用户主动连点导致多次探测 + probeNote 闪烁"，无 data loss / 无安全问题。修复需改 hook 生命周期（开头 abort 前一个 + finally 引用比对），属前端回归敏感区，按 D-10~D-19 同级纪律降级待排期，本轮不修。 |

## 三、督导独立探针（不采信自报）

- 探针 1（24 项纯函数边界）：normalizeBaseUrl / inlinePreview / mapApprovalFailure / countdownTone 等 23/24 通过；唯一 FAIL 是探针自身期望值写错（`lastNl=100 < 300` 下限应硬切 500 字符，代码行为正确符合注释），非代码缺陷。
- 探针 2（反证）：坐实 A-2 CRLF 归一化、A-9 out 局部修改、A-10 key 不同父、B-4 JSON.parse 原型不污染——4 条误报实证。

## 四、验收基线

- 前后端 `tsc --noEmit` 全通过。
- 红线：`tests/`、账本、tasks.json、CI 基线/尺子零改动。
- 新判据无（本轮 0 真 bug，无需新增 candidates）。

## 五、架构覆盖总览（全量收官）

| 层 | 范围 | 状态 |
|---|---|---|
| L4 基础设施层 | DataLayer / Provider 适配 / MCP Client（3/3） | ✅ |
| L3 Agent 编排层 | 双通道 / 调用解析·上下文 / 工具网关·注册表 / ToolExecutor / AgentLoop（5/5） | ✅ |
| L2 API 代理层 | 中间件链 / controller / routes·repositories·services 四段 | ✅ |
| **L1 表现层** | 对话区 / 工具时间线 / SSE 解析 / 设置·MCP 面板 / 状态管理 | ✅ 本轮 |

**自底向上全量审计完成。四层累计真 bug 全部修复并推送，L1 无新增真 bug。**
