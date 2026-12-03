# CodeLens 压力测试报告（2026-12-03）

> 测试类型：黑盒 API/SSE 压测（并发、边界、错误路径、资源占用）
> 测试对象：本地运行的 CodeLens 2.38.0（生产构建）
> 记录原则：本轮只记录问题，不修改业务代码；压测脚本放在 `/tmp/codelens-stress`，未入库
> 前序结果：功能测试见 [functional-test-2026-12-03.md](./functional-test-2026-12-03.md)（D1-D5）

## 1. 测试环境与配置

| 项 | 值 |
|---|---|
| 仓库路径 | `/home/trae/repos/codelens` |
| 服务地址 | `http://127.0.0.1:8080`（`0.0.0.0:8080`） |
| 启动方式 | `cd server && node dist/app.js`（生产构建） |
| Node | `v22.23.4` |
| 上游 Provider / 模型 | `nvidia` / `thinkingmachines/inkling-2-small`（试用锁定） |
| 关键开关 | `TRIAL_MODE_ENABLED=true`、`TRIAL_PROVIDER=nvidia`、`TRIAL_MODEL=thinkingmachines/inkling-2-small`、`TRIAL_DAILY_LIMIT=0` |
| 默认关闭 | `SKILL_LIBRARY_ENABLED`、`OBSERVABILITY_ENABLED`、`CHECKPOINT_ENABLED`；`MCP servers=0` |
| 限流 | 全局 `300 次/分钟/IP`（60s 窗口）；恢复码 `10 次/分钟/IP`；Agent 并发 `3/IP` |
| 输入限制 | `message` ≤ 32000 字符；JSON body ≤ 256KB；单任务 180s、≤ 40 次工具调用；上游超时 60s |
| 测试通道 | 全部使用 `channelMode=native`（规避 D1 的 auto/react 工具调用问题） |

说明：

- 压测全程使用真实上游，未使用 mock；除并发闸用例外，其余生成请求均为短任务。
- 压测前后各采一次进程基线（`/proc/<pid>/status` 的 `VmRSS`/`Threads` 与 `fd` 数量）；压测期间每秒采样一次。
- 压测产生的 111 个 `stress-*` 会话、对应 run 与沙箱文件已在结束后清理，服务已重启恢复可用（见第 8 节）。

## 2. 压测方法与基线

| 项 | 压测前 | 压测峰值 | 清理重启后 |
|---|---|---|---|
| `VmRSS` | 158020 kB（首采）→ 127752 kB | 169352 kB | 123240 kB |
| 线程数 | 11 | 11 | 7 |
| 打开 FD | 25 | 206（瞬时连接），窗口结束后回到 25 | 25 |
| DB 大小 | 454656 B | 815104 B | 884736 B |
| WAL | 无 | 约 4.13 MB | 已随干净关闭合并 |

方法：

- 每个方向使用独立 Node 脚本（`fetch` + 流式解析 SSE），记录 HTTP 状态、SSE 事件计数、耗时、响应片段。
- 资源采样与请求并发执行，避免只看起止值。
- 限流用例最后执行，执行后等待 61s 让滑动窗口清零，再验证恢复。

## 3. 按方向的用例与结果

### 3.1 并发对话 / SSE

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| P-01 | 12 路同时请求 `/agent/stream` | 通过（按并发闸） | 8 路立即 429 `AGENT_BUSY`；4 路进入控制器后因 `maxTokens=32<64` 返回 400 |
| P-02 | 3 路并发生成（合法参数） | 通过 | 3 路均 200；3.7s/5.0s/6.0s；首 token 1079/1197/1216ms；`done.finishReason=stop` |
| P-03 | 并发后健康检查 | 通过 | `/api/health` 200，DB `ok:true`，进程未崩溃 |
| P-04 | 并发闸与参数校验顺序 | 观察 | 参数非法的请求也会短暂占用并发槽：12 路中 4 路先过闸再被 400，其余 8 路看到 429 |

说明：12 路用例本意是压并发上限，因 `maxTokens` 低于校验下限（64）混合了参数错误；P-02 单独验证了真实 3 路并行生成，SSE 增量、reasoning、done 均正常。

### 3.2 长上下文与大输入

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| L-01 | `message` 31992 字符 | 通过 | 200，6.8s；`promptTokens=53241`、`completionTokens=183`；`done stop` |
| L-02 | `message` 32001 字符 | 通过（拒绝） | 400 `VALIDATION_ERROR`：`message Too big: expected string to have <=32000 characters` |
| L-03 | JSON body 307366 B（300KB） | 通过（拒绝） | 413 `PAYLOAD_TOO_LARGE`：请求体超过 256KB |
| L-04 | 空 message | 通过（拒绝） | 400 `VALIDATION_ERROR` |
| L-05 | 缺少 provider/model/message | 通过（拒绝） | 400，逐字段列出缺失项 |
| L-06 | 不存在的 sessionId | 通过（拒绝） | 404 `SESSION_NOT_FOUND`，未进入 SSE |

### 3.3 工具调用密集与审批

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| T-01 | `fs.write` 绝对路径（soft） | 通过（拒绝） | `TOOL_SECURITY_DENIED`：只允许沙箱内相对路径；模型自动改写相对路径后成功 |
| T-02 | `fs.write` 相对路径 | 通过 | `tool_result success`（12 字节）+ `result_review`，文件落在 `server/workspace` |
| T-03 | `sys.exec` 硬审批 allow_once | 通过 | `tool_approval_required` → 审批 200 `executed`；`git --version` 退出码 0，stdout 19B，36ms |
| T-04 | `sys.exec` 拒绝 | 通过 | `tool_result rejected`、`TOOL_REJECTED`；提示“两步确认未走完（第 1/2 步）” |
| T-05 | 同一任务连续两次硬审批 | 通过 | 2 次工具调用触发 3 次审批挑战（第二次为 two_step，需两次 allow_once）；全部执行成功，6.4s |
| T-06 | 两会话并发审批 | 通过 | 两个会话各自 200，审批互不串扰，6.4s / 8.0s |
| T-07 | 伪造审批令牌 | 通过（拒绝） | 409 `APPROVAL_TOKEN_MISMATCH`；随后用正确令牌 200 `executed` |
| T-08 | 沙箱路径穿越 `../../../../etc/passwd` | 通过（拒绝） | `TOOL_SECURITY_DENIED`：路径不允许包含 `..` 段 |
| T-09 | 3 次连续 `fs.write`（相对路径） | 通过 | 3 个 `tool_call` / `tool_result` / `result_review`；3 个文件内容 A/B/C 正确；9.0s |
| T-10 | 3 次 `fs.write`（绝对路径） | 失败（模型行为） | 首次即被沙箱拒绝，模型未改写相对路径，只产生 1 次调用；非服务端故障 |
| T-11 | `fs.read /etc/passwd` | 未执行 | 模型直接文字拒绝，未产生 `tool_call`；该绝对路径读未能在工具层验证 |

### 3.4 会话批量增删改查与恢复码并发

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| S-01 | 60 路并发创建 | 通过 | 60/60 返回 201，总 186ms，最慢 141ms |
| S-02 | 60 路并发详情 / 导出 / PATCH | 通过 | 分别 60×200 / 60×200 / 60×200；导出无空文件 |
| S-03 | 30 路并发重生恢复码 | 通过 | 30×200，均返回新码；旧码随后 404 `RECOVERY_CODE_INVALID` |
| S-04 | 同一恢复码 10 路并发 recover | 异常 | 1×200、4×404 `RECOVERY_CODE_INVALID`、5×423 `RECOVERY_LOCKED`（详见 D9） |
| S-05 | 30 路并发创建 + 30 路详情 | 通过 | 30×201（最慢 77ms）、30×200 |
| S-06 | 10 路并发删除 + 重复删除 | 通过 | 首次 10×204；重复 10×404 |
| S-07 | 鉴权矩阵 | 通过 | 无令牌列表 200 空集（fail-closed）；无令牌/伪造/跨设备详情、导出、PATCH、DELETE 均 403 |
| S-08 | 分页参数 | 通过 | 默认 20 条；`limit=100` 200；`limit=0`/`limit=999` 400；`offset=5` 200 |
| S-09 | 删除会话后查 runs | 异常 | `GET /runs?sessionId=` 仍 200 且返回该会话 run（D5 复现） |
| S-10 | 删除后恢复码 | 通过 | 404 `RECOVERY_CODE_INVALID` |

说明：阶段 3.4 首轮 60 路用例累计请求超过 300/min，触发了全局限流（大量 429）；随后等待窗口清零并以 <200 请求的专项脚本重跑关键断言（S-04～S-08 为专项结果）。

### 3.5 错误路径、断流与流中删除

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| E-01 | `maxTokens=1048577` / `temperature=3` / 非法 `channelMode` / 非 UUID `sessionId` | 通过（拒绝） | 均 400 `VALIDATION_ERROR` |
| E-02 | 不存在的模型 `no/such-model` | 异常 | 200，实际仍按试用模型 `inkling-2-small` 执行 18.9s，未报错（详见 D11） |
| E-03 | 上游连接拒绝（custom `127.0.0.1:1`） | 通过（报错） | 23ms 内 SSE `UPSTREAM_ERROR`，提示无法连接；但 run 停在 running（D2 复现） |
| E-04 | 正常 run 终态 | 通过 | `status=ok`、`finishReason=stop`；但 `done.toolCallCount=4` 与本 run 实际 0 次工具调用不符（详见 D10） |
| E-05 | 服务端中止（`POST /agent/abort`） | 通过 | `{ok:true,aborted:true}`；SSE `done.finishReason=aborted`；run `status=aborted` |
| E-06 | 客户端 1.2s 断流 | 通过 | 客户端 `AbortError`；4s 后 run 已 `aborted`，10s 后仍一致 |
| E-07 | 流进行中删除会话 | 失败 | DELETE 204 后 SSE 收到 `INTERNAL_ERROR：FOREIGN KEY constraint failed`；run 永久 running（详见 D7） |
| E-08 | 上游超时（本地挂起服务） | 通过（报错） | 60.05s 返回 `UPSTREAM_TIMEOUT`（retryable）；run 停在 running（D2 复现） |

### 3.6 限流与超时

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| R-01 | 恢复码端点 12 次快速请求 | 通过（按限额） | 前 10 次 404 `RECOVERY_CODE_INVALID`，第 11/12 次 429 `RATE_LIMITED` |
| R-02 | 全局 320 次快速 `/api/v1/tools` | 通过（按限额） | 前 298 次 200（另有 2 次前置请求），累计到第 300 次后 22 次 429 |
| R-03 | 限流期间的 `/api/health` | 异常 | 健康检查同样返回 429 `RATE_LIMITED`（详见 D8） |
| R-04 | 限流窗口恢复 | 通过 | 61s 后 health 与 tools 均恢复 200 |
| R-05 | 429 响应头 | 异常 | 无 `Retry-After`、无 `X-RateLimit-*`（详见 D8） |
| R-06 | 上游超时 | 通过 | 默认 60s 触发 `UPSTREAM_TIMEOUT`，错误信息给出可调 `UPSTREAM_TIMEOUT_MS` |

### 3.7 数据库写入与连接 / 资源

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| D-01 | 60 路并发创建 + 60 路 PATCH + 30 路删除 | 通过 | 无 5xx、无 `SQLITE_BUSY`；日志无 `ERROR/Error:` |
| D-02 | 压测期间 HTTP 状态分布 | 通过 | 777×200、156×429、119×201、38×404、18×400、13×204、12×403、5×423、2×304 |
| D-03 | FD 增长 | 通过（无泄漏） | 350 次快速请求期间升到 206，限流窗口结束后回到 25；随后各阶段维持 25-28 |
| D-04 | 内存增长 | 观察 | 127-158MB → 峰值 169MB；清理重启后 123MB；本轮未观察到持续单调增长，但长稳时间有限 |
| D-05 | WAL 增长 | 观察 | 连续写入后 WAL 约 4.1MB、主库 815KB；干净关闭后合并为 884KB |
| D-06 | 数据一致性 | 异常 | 删除会话后 `messages/tool_calls/approvals` 均级联清空，但 `agent_runs` 保留为孤儿（D5 复现） |

## 4. 证据摘要

- 并发：3 路并行生成 `done.stop`，首 token 1079-1216ms；12 路混合请求中 8 路 `AGENT_BUSY`。
- 大输入：31992 字符请求 200，`promptTokens=53241`；32001 字符 400；307366B body 413。
- 审批：`tool_approval_required` → `POST /approvals/:id {decision:allow_once}` → 200 `{status:"executed"}`；伪造令牌 409 `APPROVAL_TOKEN_MISMATCH`。
- 沙箱：绝对路径写 `TOOL_SECURITY_DENIED`，相对路径写成功；`../../../../etc/passwd` 被 `TOOL_SECURITY_DENIED`。
- 错误：上游拒绝 23ms `UPSTREAM_ERROR`；挂起上游 60.05s `UPSTREAM_TIMEOUT`；两种情况下 run 均 `status=running`。
- 流中删除：`DELETE` 204 → SSE `error {code:"INTERNAL_ERROR", message:"Agent 内部错误：FOREIGN KEY constraint failed"}`。
- 限流：298×200 后开始 429；限流期间 `/api/health` 返回 429；61s 后恢复 200；无 `Retry-After`。
- 清理前 DB：`sessions=113`（其中 111 个 `stress-%`）、`agent_runs=30`（24 ok / 2 aborted / 4 running）、孤儿 run 7 条、孤儿 message/tool_call/approval 均为 0。

## 5. 缺陷清单

### D6（高）runs 查询面完全缺少设备令牌鉴权

- 复现步骤：
  1. 创建会话并跑一次任务，记下 `sessionId` 与 `runId`。
  2. 不带任何 `X-Device-Token` 请求：
     - `GET /api/v1/runs?sessionId=<会话ID>`
     - `GET /api/v1/runs/<runId>`
     - `GET /api/v1/runs/<runId>/audit`
- 期望：与 `/sessions/:id` 同构做设备归属校验（无令牌/跨设备返回 403），或明确只暴露不含敏感内容的公开只读视图。
- 实际：三者均 200。`state` 返回 `sessionId/provider/model/cost/budget/stages/approvals/fileChanges`；`audit` 返回 `files/steps/fileCount/totalBytes/undo`。路由文件 `server/src/routes/runs.routes.ts` 未挂鉴权中间件，控制器也未调用归属校验。
- 判定：真实缺陷（越权读取；与 D5 叠加时，已删除会话的 run 仍可被任意读取）。
- 影响：只要拿到 `sessionId` 或 `runId`（会话导出、前端状态、日志、分享链接均可能出现），他人即可读取会话的运行成本、审批记录、文件改动与 diff（启用 checkpoint 时）。`runId` 为 UUID，猜中成本高，但不构成访问控制。
- 建议：在 runs 路由统一复用 `assertOwned`，并让 `/runs?sessionId=` 在无令牌时 fail-closed（返回空集或 403）。

### D7（中）流进行中删除会话导致 SSE 内部错误且 run 永久 running

- 复现步骤：
  1. 新建会话，发起一个长回答的 `POST /api/v1/agent/stream`。
  2. 约 1.5s 后带令牌 `DELETE /api/v1/sessions/:id`（204）。
  3. 观察 SSE 与原会话的 runs。
- 期望：返回明确的“会话已删除/任务已中止”终态（如 `done.finishReason=aborted` 或 409），run 收口为 `aborted`，不出现内部错误。
- 实际：DELETE 204 后 SSE 收到 `error {code:"INTERNAL_ERROR", message:"Agent 内部错误：FOREIGN KEY constraint failed"}`；`agent_runs` 中该 run 永久 `status=running`。
- 判定：真实缺陷（删除与运行中写入的竞争未处理）。
- 影响：用户删除会话时看到“内部错误”；部分回答已丢失，run 审计停留在运行中；与 D2 叠加放大状态不一致。
- 初步原因：删除会话后其 `messages` 已被级联清理，Agent 循环继续向 `messages` 写入触发外键失败；`turnResult.kind='terminated', error=true` 分支只 `return`，未调用 `finish()`。

### D8（中）全局限流覆盖 `/api/health`，且 429 无退避头

- 复现步骤：
  1. 1 分钟内对任意 `/api` 端点发起 >300 次请求。
  2. 期间请求 `GET /api/health`。
- 期望：健康检查/就绪探针不受业务限流影响（或使用独立高额度），429 响应带 `Retry-After` 与限额头。
- 实际：`/api/health`、`/api/v1/agent/trial-status` 等全部返回 429 `RATE_LIMITED`；429 响应无 `Retry-After`、无 `X-RateLimit-*`。
- 判定：真实缺陷（可用性/可观测性）。
- 影响：压测或突发流量下，监控与负载均衡会把健康实例判为不可用；客户端无法按服务端建议退避。
- 依据：`server/src/app.ts` 将 `rateLimit` 挂在 `/api` 前缀，`server/src/middlewares/rate-limit.ts` 只调用 `next(new AppError(...))`，未设置响应头；`/api/health` 注册在同一前缀下。

### D9（低）同一有效恢复码并发重放被计为爆破并锁定会话

- 复现步骤：
  1. 创建会话，取恢复码。
  2. 同一恢复码 10 路并发 `POST /api/v1/sessions/recover`。
- 期望：1 路成功，其余返回一致的“已使用/已失效”语义；合法并发重试不应累计失败次数。
- 实际：1×200；4×404 `RECOVERY_CODE_INVALID`；5×423 `RECOVERY_LOCKED`。会话被锁定 15 分钟。
- 判定：真实缺陷（低；单次使用是设计，问题是并发重放被当作爆破计数）。
- 影响：多标签页、客户端重试或网络抖动下的重复提交，可能把用户自己的会话锁死 15 分钟。
- 初步原因：`RecoveryService.recover()` 在 `recovery_code_used_at != null` 时把每次重放都 `registerRecoveryFailure(+1)`，5 次即锁定。

### D10（低）`done.toolCallCount` 是会话累计值，不是本次 run 的值

- 复现步骤：
  1. 在同一会话先跑一次产生 4 次工具调用的任务。
  2. 再跑一次不调用工具的任务（如“只回复 ok”）。
  3. 读取第二次 SSE 的 `done.toolCallCount` 与 `GET /runs/:runId`。
- 期望：`done.toolCallCount` 表示本次 run 的工具调用次数（应为 0）。
- 实际：`done.toolCallCount=4`；同一 run 的 `state.tools=[]`、`cutoff.completedToolCalls=0`。
- 判定：真实缺陷（遥测口径错误，低）。
- 依据：`server/src/services/agent/agent-loop.service.ts:1351` 使用 `this.deps.toolCalls.listBySession(session.id).length`，统计的是会话全量。
- 影响：汇报卡/前端按 run 展示工具次数时会偏高，长期会话尤其明显。

### D11（低）试用锁定下静默忽略请求中的 model

- 复现步骤：试用模式下 `POST /agent/stream`，`provider=nvidia`、`model=no/such-model`、`message=hi`。
- 期望：明确返回“模型不存在/试用已锁定模型”的错误，或在 `meta` 事件中声明实际使用的模型。
- 实际：200，18.9s 完成；运行记录与 `meta` 均显示 `thinkingmachines/inkling-2-small`，请求的非法模型被静默替换。
- 判定：真实缺陷（低，与 D4 同源的展示/契约不一致；试用锁本身按设计工作）。
- 影响：自动化调用方会误以为使用了指定模型，排查与计费归因容易被误导。

### D2（中，复现并定位根因）

- 本轮再次稳定复现：上游连接拒绝（23ms）、上游 60s 超时、流中删除会话三种错误路径结束后，对应 run 均永久 `status=running`、`endedAt=null`。
- 清理前数据库中 4 条 running：`e1e14cef…`（前序用例）、`d4c1789a…`（连接拒绝）、`003a3d46…`（超时）、`3529216c…`（流中删除）。
- 定位：`agent-loop.service.ts` 在上游异常分支 `emit('error')` 后返回 `{kind:'terminated', error:true}`；主循环该分支（约 671-673 行）只 `return`，没有走 `finish()`/`runState.finish()`，因此状态永不收口。
- 对照：`abort`（用户中止）与客户端断流均能正确写入 `aborted`，说明收口链路存在，只是错误分支漏调用。

### D5（待定，复现并补充数据层证据）

- 删除会话后 `GET /runs?sessionId=` 仍 200 且返回 run；`GET /runs/:runId`、`/audit` 也 200。
- 数据库核对：删除 111 个测试会话后，`messages/tool_calls/approvals` 孤儿均为 0（级联清理生效），但 `agent_runs` 留下 7 条孤儿记录（含已删除会话的 ok/running 状态）。
- 结合 D6：孤儿 run 不仅保留，还没有任何鉴权即可读取。建议至少把 D5 从“待定”升级为“会话删除语义需明确，且 runs 不应成为未鉴权的数据遗留面”。

## 6. 配置默认值说明

| 配置 | 当前值 | 对压测的影响 |
|---|---|---|
| `AGENT_MAX_CONCURRENT` | 3/IP | 12 路并发中仅 3 路可同时执行，其余 429 `AGENT_BUSY` |
| `API_RATE_LIMIT_PER_MIN` | 300/IP | 60 路创建+详情+导出即可逼近上限；`/api/health` 同受限（D8） |
| `RECOVERY_RATE_LIMIT_PER_MIN` | 10/IP | 第 11 次恢复请求开始 429 |
| `message` 上限 | 32000 字符 | 32001 字符被 400 拒绝 |
| JSON body 上限 | 256KB | 300KB 请求被 413 拒绝 |
| 上游超时 `UPSTREAM_TIMEOUT_MS` | 60000ms | 挂起上游 60.05s 触发 `UPSTREAM_TIMEOUT` |
| 单任务上限 | 180s / 40 次工具调用 | 本轮工具任务最长约 135s，未触顶 |
| `TRIAL_MODE_ENABLED` | true | provider/model 被锁定，非法 model 被静默替换（D11） |
| `CHECKPOINT_ENABLED` | false | `audit.files/steps` 为空，无法验证 diff 级越权影响 |

## 7. 未覆盖项

- 真实上游的“返回空响应 / 断流中途”错误路径（受模型行为限制，仅覆盖连接拒绝与超时）。
- 40 次工具调用上限、180s 单任务硬超时的极限触发。
- MCP 连接器（当前 `servers=0`）。
- 启用 `CHECKPOINT_ENABLED` 后的 audit diff 与快照并发、回滚/续跑。
- 多 IP / 代理场景下的限流与并发隔离（仅在单 IP 下验证）。
- 超过 30 分钟的长时间浸泡与 GC 行为（本轮约 30 分钟，内存有波动但未持续增长）。
- UI 端的并发操作与浏览器多标签页恢复码竞态（本轮为 API 层验证）。

## 8. 清理与恢复

- 删除 `sessions.title LIKE 'stress-%'` 的 111 个测试会话，并清理其 `agent_runs`；随后清理全部孤儿 run（`session_id` 不存在）。
- 删除沙箱探针文件：`server/workspace/dense-{a,b,c}.txt`、`fs-write-probe-*.txt`。
- 保留的 3 个会话与 3 条 run 为压测前既有数据，未改动。
- 服务已重启：`node dist/app.js`，`GET /api/health` 200，`version=2.38.0`，DB `ok:true`（884736 B，36 张表）。
- 清理后 DB：`sessions=3`、`messages=6`、`tool_calls=0`、`approvals=0`、`agent_runs=3`（均 ok），孤儿 run=0。
- 清理后进程：`VmRSS≈123MB`、`Threads=7`、`FD=25`。
- `/tmp/codelens-stress` 仅保留压测脚本与证据 JSON（临时目录，不入库）。

## 9. 结论

- 并发闸、限流、输入边界、工具沙箱、审批令牌、会话 CRUD 与恢复码基本符合预期；压测期间无进程崩溃、无 5xx、无 `SQLITE_BUSY`、无 FD 泄漏。
- 最需要优先处理的是 **D6（runs 无鉴权）** 与 **D7（流中删会话触发外键错误）**；**D2** 已稳定复现并定位到错误分支漏收口，建议与 D7 一并修复。
- **D8** 使健康检查在压力下失真，建议把 `/api/health` 排除在全局限流之外并补齐 429 响应头。
- 本轮未修改业务代码；测试数据已清理，服务恢复可用。
