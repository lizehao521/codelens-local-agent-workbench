# CodeLens 整体架构分层（权威：docs/agent/phase1-architecture.md §3.1 / phase2 §7.1）

## 一、整体架构分几层：4 层

| 层 | 名称 | 依赖方向 | 核心职责 |
|---|---|---|---|
| **L1** | 表现层（前端 SPA） | 顶部 | React 19 + Vite + TS + Tailwind；对话区 / 工具时间线 / 设置·工具·MCP 面板 |
| **L2** | API 代理层 | ↓ | Node + Express；routes → controllers → services → repositories + 中间件链 |
| **L3** | Agent 编排层（核心） | ↓ | AgentLoop / ChannelRouter+双通道 / ToolRegistry / ToolExecutor / ContextManager |
| **L4** | **基础设施层** | ↓ 底部 | **DataLayer(SQLite) / Provider 适配层 / MCP Client** |

> 分层依赖铁律（§3.2）：依赖只向下；services 不碰 req/res；Agent 编排层不感知 HTTP；单文件 ≤300 行；入口只装配零业务。

## 二、每层分几个部分

### L1 表现层 — 3 部分
1. 对话区（MessageList）
2. 工具调用时间线（ToolCallTimeline）
3. 设置 / 工具管理 / MCP 面板（SettingsModal / McpPanel）
- 状态：sessionStore（会话镜像）+ agentStore（工具事件时间线）

### L2 API 代理层 — 2 部分
1. **路由/控制/业务/数据四段**：routes（挂端点）→ controllers（校验+编排）→ services（业务）→ repositories（数据）
2. **中间件链**：CORS → helmet/CSP → IP 限流 → body 限长 → 日志脱敏 → 错误统一

### L3 Agent 编排层 — 5 部分
1. AgentLoopService（状态机 / 预算 / 终止条件）
2. ChannelRouter + 双通道（NativeChannel function calling / ReactChannel 提示词解析）→ 统一 ToolCallIR
3. ToolRegistry（注册 / 查询 / 启禁用 / 风险分组）
4. ToolExecutor（超时 / 重试 / 审批 / 截断 / 风险分级）+ BuiltinTool × N + McpToolAdapter
5. ContextManager（token 估算 / 滑动窗口 / 摘要压缩 / 工具结果压缩）

### L4 基础设施层 — 3 部分（A-2 起点）
1. **DataLayer（SQLite / node:sqlite）**：`repositories/*.ts`（schema / db / checkpoint / judge / plan / policy / provider-model / sandbox-grant / sandbox-permission / skill / trace）+ `services/memory/*.repository.ts`（session / message / tool-call / tool-result / approval / provider-capability）
2. **Provider 适配层**：`providers/{registry,capabilities,openai-compatible.adapter,tool-call-normalizer,rate-limit}.ts` + provider-model.repository
3. **MCP Client**：`services/mcp/{mcp-manager,mcp-tool-adapter,mcp-config.store}.ts` + `validators/mcp-{command,schema}.ts` + routes/controllers

## 三、审计顺序（从基础架构层开始，自底向上全量）

> 用户指令：从基础架构层开始全量进行。按依赖铁律自底向上：L4 → L3 → L2 → L1。

### A-2 轮范围：L4 基础设施层（全量）
按 3 部分推进，每部分 A/B 双开从零审计 + 督导复验裁决 + TDD 判据 + B 终审：

- **A-2.1 DataLayer**：schema/db + repositories + memory repositories（数据落库/回滚/并发/注入面）
- **A-2.2 Provider 适配层**：tool-call-normalizer（流式 delta 累积）/ openai-compatible.adapter / capabilities / rate-limit（不可信上游响应归一化）
- **A-2.3 MCP Client**：mcp-manager / config.store / validators（外部进程接入 / 命令校验 / 配置持久化）

> 已审计避开：`mcp-tool-adapter.ts`（E1 冲突 annotations 已修）。
> 红线：不改 tests/、账本、tasks.json、CI 基线/尺子；新判据先留 candidates/，需单独授权才 promote。

## 四、闭环定义（用户本轮确认）
1. 每轮代码修改 + 判据更新 → 提交并推送仓库（算一轮闭环收尾）。
2. A/B 双开从零审计 → 督导独立探针裁决 → 回丢修复 → B 终审 → 全量验收。
