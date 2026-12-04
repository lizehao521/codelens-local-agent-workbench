# CodeLens 压力测试报告 · 第二轮（2026-12-03）

> 测试类型：黑盒 API / SSE / MCP / 多实例配置验证（补测首轮未覆盖面）
> 测试对象：本地运行的 CodeLens 2.38.0（生产构建）
> 记录原则：只记录问题，不修改业务代码；脚本与证据 JSON 放在 `/tmp/r2`，未入库
> 前序结果：[stress-test-2026-12-03.md](./stress-test-2026-12-03.md)（D6-D11）、[functional-test-2026-12-03.md](./functional-test-2026-12-03.md)（D1-D5）

## 1. 测试环境与配置

| 项 | 值 |
|---|---|
| 仓库路径 | `/home/trae/repos/codelens` |
| 主实例 | `http://127.0.0.1:8080`（`node dist/app.js`，PID 13805） |
| 临时实例 | `:19555`（技能库启用 + 模型同步）、`:19556`（同步失败回退），独立 `AGENT_DB_PATH` |
| Node | `v22.23.4` |
| 主实例上游 | `nvidia` / `thinkingmachines/inkling-2-small`（试用锁定） |
| 默认关闭 | `SKILL_LIBRARY_ENABLED`、`OBSERVABILITY_ENABLED`、`CHECKPOINT_ENABLED`；`MCP servers=0` |
| 输入限制 | `message` ≤ 32000 字符；JSON body ≤ 256KB；单任务 180s、≤ 40 次工具调用 |
| 审批语义 | `soft` = 可逆，默认放行 + 事后审；`hard/two_step` = 前置审批 |

方法：

- 审批类用例使用真实上游 `native` 通道，由模型发起 `sys.exec` / `fs.*` / MCP 工具调用，脚本在 SSE 中捕获 `tool_approval_required` 并实时回填决策。
- MCP 用例使用自写的 stdio JSON-RPC 最小服务器（`/tmp/r2/mcp-echo-server.mjs`），验证工具注册、命名、调用与断连。
- 模型同步用例启动独立实例 + 本地 mock 模型目录（成功 / HTTP 500 两种），验证拉取、合并、失败回退。
- 上游错误用例通过 `provider=custom` + 本地 mock LLM（500/401/429/畸形响应/端口拒绝）注入。
- 每个方向结束保存证据 JSON（`/tmp/r2/out-*.json`），报告仅摘关键字段。

## 2. 用例与结果

### 2.1 令牌生命周期与越权

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| A2 | 无令牌 / 伪造令牌访问会话 | 通过（拒绝） | 均 403 `SESSION_ACCESS_DENIED` |
| A2 | 重生恢复码需设备令牌 | 通过（拒绝） | 无令牌 403；带令牌 200 并返回新码 |
| A2 | 旧恢复码在重生后使用 | 通过（拒绝） | 404 `RECOVERY_CODE_INVALID` |
| A2 | 恢复码换绑设备令牌 | 通过 | 旧令牌随后 403、新令牌 200（recover 会 rebind） |
| A3 | 跨设备读取/改/删/导出他人会话 | 通过（拒绝） | detail / PATCH / DELETE / export.md 均 403 |
| A3 | 伪造/非法审批 ID | 通过（拒绝） | 404 `APPROVAL_NOT_FOUND`（含非 UUID） |
| A3 | 不存在的会话 UUID | 通过 | 404 |

### 2.2 sys.exec 审批（高危真实路径）

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| B1 | `git status` 硬审批 → reject | 通过 | 1 次 `tool_approval_required`（high/hard）；`tool_result rejected` / `TOOL_REJECTED` |
| B2 | `git status` 硬审批 → allow_once | 通过 | 审批 200 `executed`；退出码 0，stdout 710B |
| B3 | `node --version` 两步确认 | 通过 | 2 次挑战，文案分别为「第 1/2 步」「最终确认（第 2/2 步）」；执行成功含 `v22` |
| B3b | 同会话第二次 `node` | 通过 | 仍重新发起两步确认（session grant 不满足 two_step） |
| B4 | 非白名单命令 `rm` | 通过（拒绝） | 无审批事件，直接 `TOOL_SECURITY_DENIED`：不在白名单（git,node） |
| C1 | 硬审批 allow_session 跨 run 复用 | 通过 | 第二次同参数调用 0 次审批，直接执行成功 |
| C2 | 同会话不同参数（`--version`） | 通过 | 重新挑战（授权按 tool+digest 隔离） |
| C3 | 错误审批令牌 | 通过（拒绝） | 409 `APPROVAL_TOKEN_MISMATCH`；随后正确令牌 200 执行 |
| C4 | 修订参数后重审批 | 通过 | `revise` 200 `reapproval_required`；新挑战参数为 `--version`；批准后按新参数执行 |

### 2.3 技能库（临时实例 `SKILL_LIBRARY_ENABLED=true`）

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| C1 | 启用后列表 | 通过 | `enabled:true`，返回内置技能 |
| C2 | 创建 / 重名 / 非法名 / 空步骤 | 通过 | 201 / 409 / 400 / 400 |
| C2 | 密钥拦截（OpenAI 风格 key、长 token） | 通过（拒绝） | 400 `SKILL_SECRET_DETECTED`，不回显原文 |
| C2 | 匹配模式（`q=deploy`、空 q、topK=1） | 通过 | 命中 1 条；`?q=` 返回空数组 |
| C2 | 删除不存在 / 删除存在 | 通过 | 404 / 200 |
| C3 | 8 路并发同名创建 | 通过 | 恰好 1×201、7×409（UNIQUE 兜底） |
| C4 | 20 路并发不同名创建 | 通过 | 20×201，随后按 limit 分页 |
| C4 | 越界参数 `limit=201` / `limit=abc` / `topK=999` | 观察 | 均 200 且静默截断/回落默认，不是 400（见 §4） |
| — | UI 数据面 | 通过（代码级） | `ToolSkillModal` 调用 `listSkills({limit:20})` 并按 `skills.enabled` 分支；SPA `/skills` 返回 200 |

### 2.4 MCP 接入与工具合并

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| A4 | 解释器作 command（`bash -c`） | 通过（拒绝） | 400：不允许将解释器 bash 作为 MCP 服务命令 |
| A4 | 未知字段 / 重名 server | 通过（拒绝） | 400 `Unrecognized key` / 409 already exists |
| A4 | 创建并 connect 本地 stdio server | 通过 | `mcp.r2_echo.echo`、`mcp.r2_echo.secret_probe` 注册，工具数 28→30 |
| A4 | 工具风险分级 | 通过 | 未标注工具 → `medium/soft`（实际执行不弹审批，见 D13） |
| A4 | 列表不回显 env | 通过 | `GET /mcp/servers` 不含 env 值 |
| A4 | disconnect / delete | 通过 | 断连后 `mcp.*` 工具立即不可见；删除后列表为空 |
| B6 | Agent 实际调用 MCP 工具 | 通过 | `tool_result success`：`echo:hello-r2`，approvalCount=0 |
| — | 敏感 env 键名过滤 | **不通过** | `env.MY_SECRET` 被接受（201）且明文落盘（见 D12） |

### 2.5 模型同步（临时实例）

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| C5 | `MODEL_SOURCE_URL` 为空 | 通过 | `lastStatus=disabled`，不发起请求 |
| C5 | 本地 mock 模型目录（native 格式） | 通过 | `lastStatus=success`，1 provider / 2 models；`/providers` 合并出 `mocksrc` |
| — | 上游 HTTP 500 | 通过 | 重试 3 次后 `lastStatus=error`、`lastError=上游返回 HTTP 500`；静态 provider 目录完整保留（无 mocksrc） |

### 2.6 大文件、二进制与并发写

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| D1 | `fs.read` 100KB 二进制（base64，maxBytes=100000） | 通过 | 工具成功，结果被截断/落 artifact，无崩溃 |
| D1 | `fs.read` 200KB 文本（默认 16KB） | 通过 | `truncated=true`，提示按行/关键字分段 |
| D1 | `fs.read` maxBytes=10485761（超上限） | 通过（拒绝） | `TOOL_INVALID_ARGS` |
| D2 | `fs.read ../etc/passwd` | 通过（拒绝） | 路径不允许包含 `..` 段 |
| D2 | `fs.write` 绝对路径 `/tmp/...` | 通过（拒绝） | 只允许沙箱相对路径（或白名单绝对路径） |
| D3 | 两会话并发写同一文件（经 Agent） | 观察 | 一方 create 成功；另一方调用未产出 `tool_result`（create 目标已存在时按 high/hard 进入前置审批，流等待至超时） |
| D3b | 直接并发 overwrite 同一文件（500KB×2） | 通过 | 两次均成功；最终文件为纯 A 或纯 B、长度 500000（最后写入者胜，无交织） |
| D4 | `export.md` | 通过 | 200，18.8KB，Markdown 头正常 |
| D4 | `runs/:id` 与 `runs/:id/audit` | 通过 | state 的 tools=3、stages、cost、report 与工具数一致；audit 200 |

### 2.7 上游错误与断线恢复

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| E1 | 上游 500 | 通过（错误可读） | SSE `error`：`UPSTREAM_ERROR`，含「上游服务返回错误 (HTTP 500)」；**run 停留 running（D2 复现）** |
| E2 | 上游 401 | 通过（错误可读） | `UPSTREAM_ERROR`：认证失败 + 下一步建议；**run 停留 running** |
| E3 | 上游 429 | 通过（错误可读） | `UPSTREAM_ERROR`：限速 + 建议；单次请求未自动重试；**run 停留 running** |
| E4 | 上游畸形响应 | 通过（错误可读） | `UPSTREAM_EMPTY`（retryable=true）；**run 停留 running** |
| E5 | 上游端口拒绝 | 通过（错误可读） | `UPSTREAM_ERROR`：无法连接上游；**run 停留 running** |
| E6 | 客户端中途断开（未调用 abort） | 通过 | 首个 run 自动落为 `aborted`；同会话新 run 正常 `done` |
| B7 | 审批中点 abort | 通过 | `aborted:true`，run `aborted`，随后新 run 正常 |
| B7 | `POST /runs/:id/resume` | 观察 | 默认配置返回 409 `CHECKPOINT_DISABLED`（断点续跑依赖 `CHECKPOINT_ENABLED`） |

### 2.8 同会话并发与运行中改删

| 编号 | 用例 | 结果 | 证据 |
|---|---|---|---|
| F1 | 同会话两路并发 stream | 通过 | 两路均 `done`，生成 2 个 run；消息按 seq 落库（两 user 先入，assistant 交错），无写坏 |
| F2 | stream 进行中 PATCH title | 通过 | PATCH 200，流正常 `done`，最终标题生效 |
| F3 | stream 进行中 DELETE 会话 | **复现 D7** | DELETE 204；流内 `INTERNAL_ERROR: FOREIGN KEY constraint failed`；run 停留 `running` |

## 3. 新增问题

### D12（低）MCP env 敏感键名仅全等匹配，与错误文案不一致；env 明文落盘

- 复现：`POST /api/v1/mcp/servers`，`env: {"MY_SECRET":"r2-visible-value"}` → 201。
- 期望/实际：schema 文案为「env 键名不得**包含** apiKey/token/secret/password/authorization/cookie」，但实现正则为
  `^(api-?key|token|secret|password|authorization|cookie)$`（全等），`MY_SECRET`、`GITHUB_TOKEN` 等均可绕过。
- 落盘：server 配置写入 `server/config/mcp-servers.json`，env 值明文可见（API 列表不回显，这一点正确）。
- 影响：若把「禁止敏感键名」当作安全边界，会被前缀/后缀命名绕过；实际用途又需要 `GITHUB_TOKEN` 这类键，二者需要产品口径统一。
- 建议：明确策略——要么把文案改成「不得直接使用以下键名」并补充文档（允许业务 token），要么改为包含匹配并给出白名单例外。

### D13（中）MCP 未标注工具按 soft 直接执行，与适配器注释的「每次调用都审批」矛盾

- 复现：本地 MCP server 的 `echo` 工具未声明 annotations → `risk=medium / approvalMode=soft`；Agent 实际调用时 `approvalCount=0`，`tool_result success`。
- 依据：`mcp-tool-adapter.ts` 注释明确写「An UNANNOTATED tool is a write (medium/soft): it keeps its approval prompt」「still gated on every call」；
  但执行器 R6 语义已改为「soft = 可逆，默认放行 + 事后审」。
- 影响：接入未做 annotations 的第三方 MCP（创建 issue、发消息、改配置等真实写操作）时，首次调用不会打断用户；
  若该 MCP 工具并非幂等/可逆，事后审无法阻止副作用。
- 建议：MCP 未标注工具至少按 hard 处理，或给 MCP 单独引入「首次必确认、同 digest 可复用」的会话级授权。

### D14（低-中，设计风险）custom provider 的 `customBaseUrl` 无 SSRF 校验

- 复现：`provider=custom` + 自带 `apiKey` + `customBaseUrl=http://127.0.0.1:18084/v1`，服务端直接请求该地址并回传结果（E1-E4 的 mock LLM 收到 4 次请求）。
- 对比：`http.request` 工具与 `MODEL_SOURCE_URL` 都有 SSRF/私网校验；`customBaseUrl` 没有。
- 影响：本地/桌面单机场景下这是「接入 Ollama/vLLM」的合理能力；一旦以 `HOST=0.0.0.0` 对外提供服务，等于把内网探测/回环访问面开放给任意持有账号的调用方。
- 建议：至少按部署形态区分——对外服务时禁止回环/私网/元数据地址；或增加显式「允许本机自定义端点」开关并在 UI 明示。

## 4. 复现问题

| 编号 | 复现结论 |
|---|---|
| D2 | 5 类上游错误（500/401/429/畸形/连接拒绝）均正确下发 SSE `error`，但 run 状态永久停留 `running`、无错误落库。首轮定位的 `agent-loop.service.ts` 错误分支未更新 RunState，本轮在自定义上游下稳定复现。 |
| D7 | 流进行中删除会话：DELETE 204 后流内 `FOREIGN KEY constraint failed`，run 停留 `running`。 |
| D6（相关） | `/runs?sessionId=`、`/runs/:id`、`/runs/:id/audit` 仍无鉴权（本轮未重复造数，仅确认未变）。 |

## 5. 观察项（非缺陷，供产品确认）

1. 技能库 `limit=201`、`limit=abc`、`topK=999` 均返回 200 并静默截断/回落默认值，与「参数不合法应 400」的一般约定不同；若前端依赖严格校验，需要统一。
2. 默认配置下 `POST /runs/:id/resume` 恒为 409 `CHECKPOINT_DISABLED`；「断点续跑」在 `CHECKPOINT_ENABLED=false` 时实际不可用，文档/UI 应明确。
3. 同会话允许并发 stream（F1）：两路 run 同时写消息，seq 正常但 assistant 内容交错；对「单会话单任务」的客户端可能需要显式串行化。
4. `sys.exec` 的 two_step 每次调用都重新确认（符合设计）；hard 的 `allow_session` 只在同 tool + 同 digest 下复用（C1/C2 验证正确）。
5. 客户端直接断流（E6）不会留下 running run（自动 aborted），与「错误分支」行为不一致，可作为修复 D2 的参照路径。

## 6. 清理与恢复

- 删除本轮全部 `r2-*` 会话（30 个）及级联消息/工具调用/审批/judge 记录；删除 F2 改名会话；清理 1 条孤儿 run；
  清理后回到基线：3 个会话、3 个 run、0 孤儿。
- 删除沙箱测试文件（`r2-*.txt`、`r2-big.bin`、`r2-race*.txt`）与 `.artifacts` 下 4 个测试产物。
- 停止两个临时实例与三个 mock 进程；删除临时 DB / 日志 / 临时 MCP 配置；`config/mcp-servers.json` 恢复为空。
- 主实例 `/api/health` 正常（DB ok、36 表、MCP 0/0、沙箱可写）；WAL 已 checkpoint。
