# CodeLens 功能测试报告（2026-12-03）

> 测试类型：黑盒功能测试（API + 真实浏览器 UI）
> 测试对象：本地运行的 CodeLens 2.38.0
> 记录原则：本轮只记录问题，不修改代码；发现的缺陷见第 4 节

## 1. 测试环境与配置

| 项 | 值 |
|---|---|
| 仓库路径 | `/home/trae/repos/codelens` |
| 服务地址 | `http://127.0.0.1:8080`（`0.0.0.0:8080`） |
| 启动方式 | `cd server && node dist/app.js`（生产构建，Express 同源托管前端） |
| Node / npm | `v22.23.4` / `10.9.9` |
| 上游 Provider | `nvidia` |
| 上游 Base URL | `https://integrate.api.nvidia.com/v1`（内置 provider 注册表地址） |
| 模型 | `thinkingmachines/inkling-2-small` |
| 配置位置 | `server/.env`（已被 `.gitignore` 排除，本文不记录密钥） |
| 关键开关 | `TRIAL_MODE_ENABLED=true`、`TRIAL_PROVIDER=nvidia`、`TRIAL_MODEL=thinkingmachines/inkling-2-small`、`TRIAL_DAILY_LIMIT=0` |
| 测试工具 | `curl`（API/SSE）+ Playwright 驱动本机 Chrome（UI，1440×900） |

说明：

- 测试走服务端兜底 Key 的试用通道：浏览器不填 BYOK Key 时，服务端锁定 provider/model。
- 测试产生的会话、沙箱夹具、临时实例与临时 DB 已在测试结束后清理；文中 ID 为历史记录。
- 主实例的 `provider_capabilities` 因测试写入了一条 `nvidia / inkling-2-small / supported` 探测结果，属正常能力探测落库。

## 2. 按功能面的用例与结果

### 2.1 对话 / Agent 任务

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| C-01 | UI 输入“请只回复 OK”并发送 | 通过 | 5.9s 返回 `OK`，右侧运行检视器显示通道 native，10.7k 入 / 200 出 |
| C-02 | API 基础对话（无工具） | 通过 | SSE `delta: OK`、`done.finishReason=stop`，prompt 6256 / completion 28，首 token 1122ms，总 3.4s |
| C-03 | 原生通道文件读取（fs.read） | 通过 | `tool_call fs.read` → `tool_result success`，读取 `fixture-test.txt` 后回答 `CL-2026-1203` |
| C-04 | 软审批文件写入（fs.write） | 通过 | 创建 `approval-test.txt`（14 字节），工具结果后收到 `result_review` 事件 |
| C-05 | auto 通道工具任务（能力未缓存） | 失败 | 首次 `UPSTREAM_EMPTY`（计费 86 token）；重试把模型私有标记当正文输出，`toolCallCount=0`，文件未读取（详见 D1） |
| C-06 | react 通道工具任务 | 失败 | 同 C-05，模型输出 `<|message_model|><|content_invoke_tool_json|>{"name":"fs_read",...}`，ReAct 解析器未识别（详见 D1） |
| C-07 | 硬审批（sys.exec，high/hard） | 未覆盖 | 未执行高风险命令；工具元数据已确认 `sys.exec` 为 `risk=high, approvalMode=hard` |

### 2.2 会话管理

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| S-01 | 创建会话 | 通过 | `POST /api/v1/sessions` → 201，返回 `session`、`recoveryCode`、`deviceToken` |
| S-02 | 列表无设备令牌 | 通过 | 200，`items=[]`（fail-closed，防越权） |
| S-03 | 列表带设备令牌 | 通过 | 200，返回本人会话 |
| S-04 | 详情无令牌 / 有令牌 | 通过 | 403 `SESSION_ACCESS_DENIED` / 200 |
| S-05 | 修改标题 | 通过 | `PATCH /sessions/:id` → 200，标题更新 |
| S-06 | 用量查询 | 通过 | 200，返回 prompt/completion/total 与按消息明细 |
| S-07 | 导出 Markdown | 通过 | 200，含 15 条消息、3 次工具调用、累计 tokens |
| S-08 | 重生恢复码 | 通过 | 200 返回新码；旧码随后使用 → 404 `RECOVERY_CODE_INVALID` |
| S-09 | 恢复会话 | 通过 | 200，返回新 `deviceToken`；旧令牌随后访问 → 403 |
| S-10 | 删除会话 | 通过 | 无令牌 403；带令牌 204；再查详情 404 |
| S-11 | 删除后按 sessionId 查 run | 异常 | 仍返回该会话的 run 摘要（详见 D5） |

### 2.3 技能库

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| K-01 | 主实例默认状态 | 通过（按配置） | `GET /skills` → `enabled:false`、`skills:[]`；创建/删除 → 409 `SKILL_LIBRARY_DISABLED` |
| K-02 | 临时启用实例：列表 | 通过 | 启动时 seed 5 条技能 |
| K-03 | 临时实例：创建 | 通过 | `POST /skills` → 201，返回完整技能对象 |
| K-04 | 临时实例：匹配 | 通过 | `GET /skills?q=deploy` 命中刚创建的 `deploy-check` |
| K-05 | 临时实例：删除 | 通过 | 首次 200 `{deleted:true}`；重复删除 404 `SKILL_NOT_FOUND` |
| K-06 | 密钥入库拦截 | 通过 | description 含 `api_key=sk-...` → 400 `SKILL_SECRET_DETECTED`，错误信息不回显原文 |
| K-07 | 非法技能名 | 通过 | 含空格/特殊字符 → 400 `VALIDATION_ERROR` |

说明：技能库在主实例默认关闭，K-02～K-07 在 8081 端口的临时实例（独立 DB/Sandbox）验证，验证后已停止并清理。

### 2.4 审计与沙箱

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| A-01 | 读取沙箱权限 | 通过 | 200，`allowDirs=[]`，三个 autoApprove 均 false |
| A-02 | 提交非法目录 | 通过 | `/etc` + 相对路径 → 422，逐条返回拒绝原因，配置未被部分写入 |
| A-03 | 提交合法目录并还原 | 通过 | 200 写入 `/tmp/codelens-sbx-allow`，随后 200 还原为空 |
| A-04 | 工具清单 | 通过 | 28 个工具；`fs.read` low/none、`fs.write` medium/soft、`sys.exec` high/hard |
| A-05 | run 列表 / 详情 | 通过 | 成功 run 返回 200，含阶段、工具、成本、汇报卡 |
| A-06 | run 审计 | 通过 | 200，返回 report、budget、cost、stages、files、steps、undo |
| A-07 | 失败 run 状态 | 失败 | `e1e14cef-4a80-4857-bd60-056a440d58e9` 报错后仍 `status=running`、`endedAt=null`（详见 D2） |
| A-08 | 运行轨迹 traces | 未启用 | `enabled=false`，UI 为空（`OBSERVABILITY_ENABLED` 默认关闭） |
| A-09 | 快照 / 文件 diff | 未启用 | `CHECKPOINT_ENABLED` 默认关闭，文件证据为空 |

### 2.5 设置与 UI

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| U-01 | Provider 列表 | 通过 | 200，返回内置 provider 与模型 |
| U-02 | 能力表 | 通过 | 初始为空；native 工具调用成功后写入 `nvidia / inkling-2-small / supported / tool_calls_returned` |
| U-03 | 模型同步状态 | 通过（按配置） | 200，`disabled`，原因“MODEL_SOURCE_URL 为空” |
| U-04 | 试用状态 | 通过 | `enabled=true`，模型正确，健康检查 `ok`（657ms，16/1 tokens） |
| U-05 | 设置弹层 | 通过 | 模型与密钥、工具管理、MCP 连接器、UI 偏号、安全边界、数据管理均可见 |
| U-06 | 试用锁定展示一致性 | 失败 | 横幅固定 `nvidia/thinkingmachines/inkling-2-small`，设置页 Provider 仍显示“自定义 OpenAI 兼容端点 / 1.92.150.5:8787/v1 / 平衡”（详见 D4） |
| U-07 | 左侧能力导航 | 通过 | 判据塔、π 版本、RSI、自迭代、迭代、沙箱、技能、设置弹层均能打开 |
| U-08 | 浏览器控制台 | 异常 | 首页出现 CSP 拦截内联脚本错误（详见 D3） |

## 3. 证据摘要

- 基础对话 SSE：`event: delta {"text":"OK"}`；`event: done {"finishReason":"stop","usage":{"promptTokens":6256,"completionTokens":28},"firstTokenMs":1122}`。
- 原生工具调用：`tool_call fs.read {"path":"fixture-test.txt"}` → `tool_result success`，`content: "CodeLens 功能测试夹具\nmagic-code: CL-2026-1203\n"`。
- 软审批写入：`tool_result fs.write success`，`summary: 已创建 approval-test.txt（14 字节）`，随后 `result_review`。
- 失败 run：`GET /api/v1/runs?sessionId=...` 返回 `e1e14cef... status=running`；`GET /runs/e1e14cef...` 显示 `endedAt=null`，阶段停在 `connecting / reasoning`。
- 会话导出：15 条消息、3 次工具调用、累计 968 tokens；其中包含 D1 泄漏的模型私有工具标记原文。
- 沙箱校验：非法请求返回 `422 INVALID_ALLOW_DIRS`，rejected 为 `[{dir:"/etc",error:"系统敏感目录..."},{dir:"relative/path",error:"必须是绝对路径"}]`。
- UI 截图：测试时生成于 `/tmp/ui-chat.png`、`/tmp/ui2-settings.png`、`/tmp/ui2-技能.png` 等（临时文件，未入库）。

## 4. 缺陷清单

### D1（高）推理模型在 auto/react 通道下无法完成工具调用

- 复现步骤：
  1. 新建会话（或使用已有会话），provider `nvidia`、model `thinkingmachines/inkling-2-small`。
  2. `POST /api/v1/agent/stream`，`channelMode=auto`（能力表尚无该模型探测行）或 `channelMode=react`。
  3. message 要求“用 fs.read 读取 fixture-test.txt”。
- 期望：产生 `tool_call` 与 `tool_result`，读取文件后回答 `CL-2026-1203`。
- 实际：
  - 首次 auto：SSE `error UPSTREAM_EMPTY`（上游计费 86 token，无正文/无工具调用）；run 停在 running。
  - 重试：把 ` <|message_model|><|content_invoke_tool_json|>{"name":"fs_read","args":{"path":"fixture-test.txt"}}<|end_message|>` 作为普通正文输出，`toolCallCount=0`，文件未被读取。
- 判定：真实缺陷（模型兼容性/通道选择）。
- 初步原因：`providers/capabilities.ts` 中 nvidia 静态能力 `nativeTools=false`；auto 的能力探测 `max_tokens=16` 容易被推理内容吃满，探测未通过后降级 ReAct；该模型不按 ReAct 约定的 `<tool_call>{"tool":...,"arguments":...}</tool_call>` 格式输出。
- 影响：首次使用或手动选择 ReAct 时，所有依赖工具的 Agent 任务失败；UI 会把私有标记原样展示给用户。
- 规避：在设置中把通道切到“原生工具（native）”；一次 native 成功调用后能力表缓存 `supported`，之后 auto 会自动选 native。

### D2（中）失败 run 永久停留在 running

- 复现步骤：
  1. 触发一次上游空响应（如 D1 的首次 auto 请求）。
  2. `GET /api/v1/runs?sessionId=<会话ID>`，再 `GET /api/v1/runs/<runId>`。
- 期望：run 进入 `error` / `failed` 终态，写入 `endedAt` 与错误汇报。
- 实际：run `e1e14cef-4a80-4857-bd60-056a440d58e9` 始终 `status=running`、`endedAt=null`，阶段停在 `connecting / reasoning`。
- 判定：真实缺陷（run 状态机错误路径未收口）。
- 影响：审计台显示“运行中”不消失，无法据 run 状态判断任务已失败；汇报卡缺失。

### D3（低）CSP 拦截首页内联主题脚本

- 复现步骤：打开 `http://127.0.0.1:8080`，查看浏览器控制台。
- 期望：无 CSP 错误，主题防闪烁脚本正常执行。
- 实际：`Executing inline script violates the following Content Security Policy directive 'script-src 'self' cdn.jsdelivr.net cdn.tailwindcss.com unpkg.com'...`。
- 判定：真实缺陷（CSP 配置与 `client/index.html` 内联脚本不匹配）。
- 影响：主题初始化脚本被拦截，可能出现主题闪烁；控制台持续报错。

### D4（低）设置页展示的上游与试用锁定不一致

- 复现步骤：试用模式（未配置 BYOK Key）下打开设置 → 模型与密钥。
- 期望：设置页展示实际生效的 `nvidia / thinkingmachines/inkling-2-small` 与锁定状态。
- 实际：Provider 下拉显示“自定义 OpenAI 兼容端点”，Base URL `http://1.92.150.5:8787/v1`，模型“平衡”；与横幅“固定模型 thinkingmachines/inkling-2-small”不一致。
- 判定：真实缺陷（展示/一致性问题，非调用错误；服务端仍按试用锁执行）。
- 影响：用户可能误判当前上游与模型，排查问题时产生误导。

### D5（待定）删除会话后 run 仍可查询

- 复现步骤：创建会话并跑一次任务 → 删除会话（204）→ `GET /api/v1/runs?sessionId=<已删除ID>`。
- 期望：按产品定义要么级联清理，要么明确保留并标注会话已删除。
- 实际：仍返回该会话的 run 摘要（含 runId、status、耗时、token）。
- 判定：待产品确认。可能是审计保留设计，也可能是会话删除未清理内存 RunState；暂不定性为 bug。

## 5. 配置默认值说明

| 配置 | 默认/当前值 | 对测试的影响 |
|---|---|---|
| `HOST` / `PORT` | 默认 `127.0.0.1` / `8080` | 本次显式设 `0.0.0.0` 便于预览 |
| `SKILL_LIBRARY_ENABLED` | 空（关闭） | 主实例技能库为空，写接口 409；启用后功能正常（临时实例验证） |
| `OBSERVABILITY_ENABLED` | 空（关闭） | `/traces` 返回 `enabled:false`，审计轨迹为空 |
| `CHECKPOINT_ENABLED` | 空（关闭） | 文件快照/diff 证据为空 |
| `MODEL_SOURCE_URL` | 空 | 模型同步 `disabled`，不自动拉取上游模型列表 |
| `TRIAL_MODE_ENABLED` | `true` | 无 BYOK Key 时走服务端兜底 Key，并锁定 provider/model |
| `TRIAL_DAILY_LIMIT` | `0` | 不限每日试用次数（个人本地工作台） |
| nvidia 静态能力 | `nativeTools=false` | auto 默认探测后可能降级 ReAct，是 D1 的直接诱因 |
| 能力探测预算 | `maxTokens=16` | 推理型模型容易只输出 reasoning，探测被判 `probe_truncated`/失败 |
| `EXEC_TOOL_ALLOWLIST` | `git,node` | `sys.exec` 默认可执行命令受限；本次未做硬审批用例 |

## 6. 未覆盖项

- `sys.exec` 硬审批（approval_required → allow_once）完整链路未测，避免真实执行命令。
- MCP 连接器接入与调用（当前 `mcp.servers=0`）。
- 判据塔、π 版本、RSI、自迭代、迭代面板仅验证“能打开”，未做深度业务校验。
- RSI 自迭代调度、模型同步真实拉取、跨浏览器并发恢复、限流、并发上限。
- 桌面端 Electron 打包形态。
- 主实例启用技能库后的 UI 操作（仅在 8081 临时实例验证 API CRUD）。
- 失败 run 的“续跑 / resume”能力（依赖 D2 修复后的终态）。

## 7. 结论

- 基础对话、原生工具调用、会话全生命周期、沙箱权限校验、设置读取与 UI 导航可用。
- 主要风险集中在**模型工具调用通道**（D1）与**失败 run 状态收口**（D2），前者影响 Agent 任务可用性，后者影响审计可信度。
- 本轮未修改代码；D1-D5 均待后续按产品优先级处理。
