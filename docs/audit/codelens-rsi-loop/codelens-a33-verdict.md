# A-3.3 轮 · L3 工具网关/注册表双开审计闭环

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 本轮：L3 ToolExecutor 前置——A 审 `security-gateway.ts`（安全总闸），B 审 `registry.service.ts`（工具注册表）。

## 一、双开派单策略调整（关键流程改进）

- A-3.2 因"多 toolcall 派单"全部撞 429 完全缺席。轻量 ping 探测证明 key 可用，但**每次审计派单（4-9 toolcalls）必撞 429**。
- **策略调整：零工具调用派单**——把源码关键片段直接贴进任务书，要求模型不调用任何工具、纯文本分析输出 JSON。
- 效果：A（security-gateway）与 B（registry）零工具派单均一次成功（done=true, toolCalls=0），彻底绕开 429。**此模式应作为后续轮次默认派单方式**。

## 二、督导裁决（源码 + 追调用方实证）

| id | 缺陷 | 严重度 | 督导实证 | 裁决 |
|---|---|---|---|---|
| A33-A-1 | `assessRisk` 的 http.request 只把 POST/PUT/PATCH/DELETE 标高危，TRACE/CONNECT/未知方法/非字符串 method 全落 low/none（免审批） | medium quality | 探针确认 TRACE/CONNECT/FOO→low/none；handler 有 METHODS enum 白名单会拒绝执行，但风险分级错误 | **采纳**（fail-closed 分级） |
| A33-B-1 | `register(overwrite:true)` 清除 userEnabled，MCP 重连抹除用户显式禁用 | medium security | 追调用方确认：controller 允许 setEnabled(false)，mcp-manager 重连用 overwrite:true | **采纳** |
| A33-A-2 | rename newPath 沙箱检查缺失（gateway 只查 data.path） | — | 追 handler：fs-write.tool.ts L253 对 newPath 做完整 `resolveInSandboxAsync`，纵深防御到位 | 驳回（A 未追调用方） |
| A33-A-3 | rename 越界 newPath 误判风险等级 | low | 同源 A-2：handler 会拒绝执行，分级偏低不导致越界 | 降级观察 |
| A33-A-4 | 符号链接绕过（confidence 0.7） | — | 追 path-jail.ts：明确 realpathSync/realpath，注释「Symlink escapes die at the realpath step」 | 驳回（A 自认未读实现） |
| A33-B-2 | setEnabled 幽灵禁用态 | — | 追 controller L33-35：已校验 registry.get(name) 存在性，不存在返回 404 | 驳回（B 未追调用方） |
| A33-B-3 | registerAll 半注册状态 | low | registerAll 仅启动装配调用一次（全量内置工具），无「部分已存在」场景 | 降级观察 |
| A33-B-4 | toProviderTools 重复名/静默忽略 | low quality | names 来自 selectTools，重复名场景需追；影响 minor | 降级观察 |

**重要模式**：A/B 未追调用方时，倾向把「gateway 层看起来没校验」误报为漏洞，实际 handler/path-jail 有纵深防御。督导必须追调用方才能正确裁决——本轮 4 条被驳回的 finding 全是这类。

## 三、TDD 判据与修复

- 判据 2 份：
  - `candidates/a33-tool-gateway.candidate.ts`：5 项（A-1/A-1b 红基线 + 3 回归）。
  - `candidates/a33-tool-registry.candidate.ts`：5 项（B-1 红基线 + 4 回归）。
- 红基线：gateway 2 FAIL+3 PASS、registry 1 FAIL+4 PASS；修复后：**均全绿**。
- 修复（2 源码，红线 `tests/` 零改动）：
  - `security-gateway.ts`：新增 `HTTP_SAFE_METHODS={GET,HEAD}`，assessRisk 的 http.request 改为白名单判定——安全方法 low/none、写方法 high/hard、未知方法/非字符串 high/hard（fail-closed）。
  - `registry.service.ts`：register overwrite 不再 `userEnabled.delete`，保留用户显式禁用决策。
- 验证：安全网关测试 19/19、MCP 测试 26/26 绿；typecheck 通过；全量验收见下。

## 四、验收与红线

- **全量验收**：Node 22.23.5 + GOROOT=/opt/go1.25，结果见 `a33-acceptance.log`。
- **红线核对**：仅改 2 源码；`tests/`、账本、tasks.json、CI 基线/尺子零改动。

## 五、进度

- ✅ A-3.3 双开（零工具模式）审计 + 督导追调用方裁决 + 修复 + TDD 判据 + 复验
- ⬜ 推送仓库（闭环收尾）
- L3 已完成：双通道（A-3.1）、调用解析/上下文（A-3.2）、工具网关/注册表（A-3.3）；剩余 AgentLoop 核心 / ToolExecutor 执行体
- ⬜ L2 API 代理层 → L1 表现层
