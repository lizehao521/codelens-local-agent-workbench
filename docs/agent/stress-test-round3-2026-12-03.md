# CodeLens 压力测试报告 · 第三轮（2026-12-03）

> 测试类型：长时间浸泡、混合负载限流、前端 E2E、导出/导入、边界输入、审批并发、Electron 壳
> 测试对象：本地运行的 CodeLens 2.38.0（生产构建）
> 记录原则：只记录问题，不修改业务代码；脚本与证据放在 `/tmp/r3`，未入库
> 前序结果：[stress-test-round2-2026-12-03.md](./stress-test-round2-2026-12-03.md)（D12-D14）、[stress-test-2026-12-03.md](./stress-test-2026-12-03.md)（D6-D11）、[functional-test-2026-12-03.md](./functional-test-2026-12-03.md)（D1-D5）

## 1. 测试环境与配置

| 项 | 值 |
|---|---|
| 仓库路径 | `/home/trae/repos/codelens` |
| 主实例 | `http://127.0.0.1:8080`（`node dist/app.js`，测试期 PID 13805，全程未重启） |
| Node / 浏览器 | Node `v22.23.4`；Chrome `157.0.8103.38`（Playwright 驱动 `/opt/google/chrome/chrome`） |
| 主实例上游 | `nvidia` / `thinkingmachines/inkling-2-small`（试用锁定） |
| 默认关闭 | `SKILL_LIBRARY_ENABLED`、`OBSERVABILITY_ENABLED`、`CHECKPOINT_ENABLED`；`MCP servers=0` |
| 并发/限流 | `AGENT_MAX_CONCURRENT=3`/IP；全局 `300/min`/IP（`/api`，含 health）；恢复码 `10/min` |
| 输入限制 | `message` ≤ 32000；body ≤ 256KB；单任务 180s、≤ 40 次工具调用 |

方法：

- 浸泡：10s 一次 `/api/health` + 60s 一次“建会话→详情→export.md→删会话”轻量 CRUD，每 30s 采样 RSS/FD/线程/DB/WAL。
- 混合负载：本地 mock LLM（`:18086`，3s 延迟 SSE）配合 `provider=custom`，用独立 curl 进程做真并发，避免真实上游波动。
- 前端：Playwright + 本机 Chrome，真实操作“新建会话 / 发消息 / 刷新 / 第二标签页 / 关标签 / 路由中断”。
- 审批：真实上游 `native` 通道由模型发起 `sys.exec`，脚本捕获 `tool_approval_required` 后并发/轮换/改参回填。
- 限流：串行突发 320 次 `/api/health` 定位 300/min 触发点；`recover` 独立窗口验证 10/min；62s 后验证窗口恢复；并发流验证 `AGENT_BUSY`。
- 证据：`/tmp/r3/soak.log`、`boundary.json`、`approval.json`、`ui-e2e*.json`、`ui-scroll.json`、`mixed-concurrency.json`、`rate-limit.json`、`recovery-limit.json`、`hdr_*.txt`、`*.png`、`mock.log`。

## 2. 浸泡与资源（30 分钟）

采样窗口 `21:20:07 → 21:50:16`（t=0–1800s，61 个样本），期间叠加了前端 E2E 与审批测试（已在时间线标注）。

| 指标 | 起点 | 中段/平台期 | 结束 | 结论 |
|---|---|---|---|---|
| RSS | 120.7 MB | 154.4–176.5 MB（t≥600s） | 171.6 MB | 无单调无界增长；最后 529s（t=1271→1800）仅 +1.06 MB（+0.62%），已进入平台期 |
| FD | 25 | 25（CRUD 瞬间最高 32） | 25 | 稳定，无句柄泄漏 |
| 线程 | 11 | 11 | 11 | 稳定 |
| DB | 1.25 MB | 0.61–0.83 MB（checkpoint 回收） | 0.83 MB | checkpoint/回收正常 |
| WAL | 563 KB | t=509s 起稳定在 3.94 MB | 3.94 MB | 有界（约 4MB 自动 checkpoint），后 23 分钟零增长 |
| HTTP | 200 | 200 | 200 | 全程 `/api/health` 200、`db.ok=true`、36 表、MCP 0/0、沙箱可写 |

- 浸泡期每小时约 60 次 CRUD + 360 次 health，远低于 300/min 阈值；未出现 429。
- 结论：本轮窗口内未见内存/FD/线程泄漏，WAL 有界；建议更长（2h+）与真实上游流量下复测。

## 3. 混合负载、并发闸与限流

### 3.1 每 IP 3 并发闸（不同会话，真并发）

6 个独立 curl 同时请求 `/api/v1/agent/stream`（各自不同会话，mock 上游 3s）：

| 结果 | 数量 | 证据 |
|---|---|---|
| 200（SSE，正常 done） | 3 | 耗时 4.2 / 5.2 / 6.5s（复测 4.6 / 6.0 / 7.6s） |
| 429 `AGENT_BUSY` | 3 | 0.06s 返回；body `{"error":{"code":"AGENT_BUSY","message":"当前并发任务过多，请稍后重试"}}` |

mock 日志 `active=1→3, peak=3`，确认上游并发被精确限制为 3；释放后第二轮 3 路全部 200。**通过**。

### 3.2 同会话并发会互相中止（见 D19）

6 个并发请求指向**同一会话**：全部返回 HTTP 200，但 5 路 SSE 以
`delta: 【任务已被用户中止】` + `done.finishReason=aborted` 结束（0 token），仅 1 路真正完成。
仅 2 次到达 mock 上游。原因：`agent-loop.service.ts` 的“单会话单任务”不变量在检测到活跃 run 时
`abortAndWait`，把中止原因归为“用户中止”。

### 3.3 混合 CRUD + 流 + health

1 路流 + 12 个建会话 + 5 次 health 并发：流 200、12×201、5×200，互不阻塞。**通过**。

### 3.4 全局 300/min 与 429 退避（D20 依据）

| 用例 | 结果 | 证据 |
|---|---|---|
| 串行突发 320 次 `/api/health` | 295×200、25×429；第 **296** 次首次 429（窗口内已有浸泡尾部约 5 次请求）；总耗时 822ms | `rate-limit.json` |
| 429 响应体 | `{"error":{"code":"RATE_LIMITED","message":"请求过于频繁，请稍后再试"}}` | 同上 |
| 429 响应头 | **无 `Retry-After`**、无 `X-RateLimit-*`；仅通用安全头与 ETag | `hdr_*.txt`、`rate-limit.json` |
| 窗口耗尽时调用 `recover` | 第 1 次即 429（全局 `/api` 限流先于恢复码业务限流生效） | `rate-limit.json` |
| 62s 后窗口恢复 | `/api/health` 200 | `rate-limit.json` |
| 恢复码独立窗口 12 次（非法码） | 10×400 `VALIDATION_ERROR`，第 **11** 次 429 `RATE_LIMITED`；确认 10/min | `recovery-limit.json` |
| `AGENT_BUSY` 429 响应头 | 3 路并发触发，~0.06s 返回；**无 `Retry-After`** | `hdr_3/4/6.txt` |

结论：300/min 与恢复码 10/min 均按预期生效，窗口恢复正确；但两类 429 均未提供退避提示（见 D20）。

## 4. 前端 E2E（Playwright，真实 Chrome）

| 用例 | 结果 | 证据 |
|---|---|---|
| 首次加载 | 通过 | 标题/侧栏/输入框渲染；仅有 1 条 CSP 控制台错误（见 D15） |
| 新建会话 + 恢复码弹窗 | 通过 | 生成 `deviceToken`/`activeSession`；“我已保存”可关闭 |
| 发送消息 | 通过 | SSE `done` 4.8s；服务端持久化 `user:63, assistant:2("51")` |
| 刷新恢复 | 通过 | 刷新后会话与助手回复“51”仍在（2 条消息） |
| 第二标签页 | 通过 | 同源 localStorage 共享，第二页看到同一会话与消息 |
| 关闭标签页（流中） | 通过 | 服务端将 run 落为 `aborted`，无 FK 错误；重开显示已持久化消息 |
| 路由中断（断网模拟） | 通过 | 显示 `NETWORK_ERROR/Failed to fetch` 与“去配置/重试”建议；解除后重试正常完成 |
| 长输出渲染 | 部分覆盖 | 单次输出被模型截断为 371 字符/30 行，未形成溢出；滚动虚拟化未验证（原因见 §11） |

## 5. 导出 / 导入

| 用例 | 结果 | 证据 |
|---|---|---|
| `GET /sessions/:id/export.md`（含消息） | 通过 | 200，1.9KB，含用户/助手消息、时间、tokens |
| 中文/阿拉伯文/emoji 标题导出 | 部分通过 | 内容正确；文件名解析见 D16 |
| 设置页“导出会话 JSON” | 通过（代码级） | `DataZone.tsx` 遍历会话详情生成 JSON blob 下载 |
| 导入 / 往返一致性 | **未覆盖（能力缺失）** | 服务端无会话导入路由（仅 `plugins/import`）；客户端无导入入口，只有恢复码。导出的 JSON/MD 无法导回，无法验证往返 |

## 6. 边界输入

| 用例 | 结果 | 证据 |
|---|---|---|
| 标题 200 字符 | 通过 | 201，原样保存 |
| 标题 201 字符 | 通过（拒绝） | 400 `VALIDATION_ERROR` |
| 100 个 emoji（200 UTF-16 单元） | 通过 | 201；101 个 emoji（202 单元）也 201 → 长度按 Unicode 码点计 |
| 中文/阿拉伯文/引号/反引号/换行/`<script>` | 通过 | 创建/读取原样往返；`<script>` 未被执行（React 转义） |
| 空 / 空白 / 仅换行标题 | 观察（见 D17） | create 均 201；PATCH 空标题 400 |
| `createdAt/updatedAt` | 通过 | 毫秒时间戳；PATCH 后 createdAt 不变、updatedAt 前进；导出转 ISO-8601 |
| message 32001 | 通过（拒绝） | 400 `VALIDATION_ERROR` |
| maxTokens=63 | 通过（拒绝） | 400 `VALIDATION_ERROR` |
| JSON body 300KB | 通过（拒绝） | 413 `PAYLOAD_TOO_LARGE` |
| 分页 `limit=101` / `offset=-1` | 通过（拒绝） | 400 `VALIDATION_ERROR` |
| 详情无设备令牌 | 通过（拒绝） | 403 |

## 7. 审批并发

| 用例 | 结果 | 证据 |
|---|---|---|
| 同一审批 5 路并发决策（3 allow_once + allow_session + reject） | 通过 | 恰好 1×200，其余 4×409 `APPROVAL_ALREADY_DECIDED`；审批写入是 `WHERE decision IS NULL` 的原子更新 |
| `reissue` 后旧/新令牌 | **不通过（见 D18）** | reissue 200 但返回**完全相同**的 token 与 expiresAt（delta=0）；旧令牌决策 200，新令牌反被 409 |
| 已决策后 `reissue` | 通过（拒绝） | 409 `APPROVAL_ALREADY_DECIDED` |
| `revise` 改参 | 通过 | 200 `reapproval_required`，新 approvalId/token，参数为 `git status --short`；批准后按新参数执行 |
| 跨会话同名工具并发审批 | 通过 | 两会话各 1 次 `tool_approval_required`，各自 allow_once 均 200，互不干扰 |
| 5 分钟过期 | 未覆盖 | 需等待 5 分钟；本轮未做时间伪造 |

## 8. Electron 桌面壳

| 检查 | 结果 |
|---|---|
| `node --check desktop/main.cjs` | 通过 |
| `desktop` 单测（`node --test`） | 22/23 通过；1 失败为 `uninstall-cleanup` 的 Windows `%APPDATA%` 路径夹具（在 Linux 上 `path.join` 产生 `/`），属环境相关 |
| 实际启动 GUI | **未覆盖** | `desktop/node_modules/electron` 未安装，且沙箱无显示服务（无 xvfb）；仅做静态与单测校验 |

## 9. 新增问题

### D15（中）CSP 阻断内联主题引导脚本，防闪烁与已存主题不生效

- 复现：加载 `http://127.0.0.1:8080/` 控制台报
  `Executing inline script violates the following Content Security Policy directive 'script-src 'self' cdn.jsdelivr.net cdn.tailwindcss.com unpkg.com'`。
- 直接证据：拦截主 bundle `/assets/index-*.js` 后加载页面，`document.documentElement.getAttribute('data-theme') === null`；
  放开 bundle 后才由 React 在挂载期设为 `light/dark`。
- 根因：`client/dist/index.html` 第 13–31 行的防闪烁内联脚本，与响应头 CSP（无 `'unsafe-inline'`/nonce/hash）冲突。
- 影响：已保存深色偏好的用户首帧可能闪白（FOUC），直到 React 挂载；脚本注释声明的“在 CSS 生效前设置 data-theme”完全失效。
- 建议：给该脚本加 CSP nonce/hash，或把主题初始化移入外部小脚本（`'self'`），或允许 `script-src` 的 hash。

### D16（低）`export.md` 的 `filename*` 未按 RFC 5987 转义，含 `'` 等字符时客户端解析失败

- 复现：标题 `العربية ... "quote" 'single' \`tick\` <script>...` 导出。
- 实际头：`filename*=UTF-8''codelens-...quote%20'single'%20%60tick%60...`
  —— `encodeURIComponent` 不转义 `' ( ) * !`，其中 `'` 是 RFC 5987 ext-value 的分隔符。
- 直接证据：`curl -OJ` 对普通标题保存为 `codelens-...md`；对该标题**解析失败后退回 URL 名 `export.md`**。
- 影响：严格客户端/浏览器可能忽略文件名或截断；当前客户端未直接使用 md 导出，影响面有限。
- 建议：用 `encodeURIComponent` 后再把 `!'()*` 替换为 `%XX`，或改用 `encodeURIComponent(...).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())`。

### D17（低）标题校验前后不一致；长度按码点而非 UTF-16

- create 允许 `""`、`"   "`、`"\n"`（均 201）；PATCH 对空标题要求 `min(1)` → 400。
- 长度：201 个 ASCII 被拒；101 个 emoji（202 个 UTF-16 单元）却被接受，说明上限按 Unicode 码点计。
- 影响：先创建空白标题再改名会经历“可创建但不可 PATCH 回空”的不对称；若前端用 `string.length` 做计数提示，会与后端码点口径不一致。
- 建议：create 也 trim + min(1)，并统一长度口径（码点或 grapheme）。

### D18（低）活跃任务中的 `reissue` 是空操作：同一 token、同一过期时间

- 复现：捕获审批后 `POST /approvals/:id/reissue` → 200，`approvalToken` 与 `expiresAt` 与原始**完全相同**（delta=0）。
- 根因链：`boundedExpiry = min(now + 5min, park.deadline)`，而原始挑战也被 clamp 到同一 `park.deadline`；
  令牌是 `HMAC(sessionId|toolCallId|toolName|argsDigest|expiresAt)` 的确定性值（无随机 nonce），故重签得到同一串。
- 影响：UI 的“延长/重发”不延长也不轮换；若令牌泄露，调用 reissue 不能使其失效。审计语义上“续期成功”具有误导性。
- 建议：令牌加入随机 nonce；reissue 明确返回“已到期上限，无法延长”而不是 200；或按 `park.deadline` 之外重新计算。

### D19（低-中）同会话并发提交会静默中止先前任务，并归因为“用户中止”

- 复现：6 路并发 `POST /agent/stream` 同一 `sessionId`（不同 curl 进程）：全部 HTTP 200，
  5 路以 `delta:【任务已被用户中止】` + `done.finishReason=aborted`（0 token）结束，仅 1 路完成。
- 依据：`agent-loop.service.ts` 在注册前若发现 `abortRegistry.isActive(session.id)` 会 `abortAndWait`；
  `run-cancel.ts` 把所有非 `shutdown` 的取消都映射为“任务已被用户中止”。
- 影响：多标签页/并发客户端对同一会话同时发送时，先发者会被后发者“静默杀掉”，提示错误归因（并非用户主动中止）；
  客户端无法区分“被新请求取代”和“用户点了停止”。第二轮 F1（2 路并发）两路均 done，说明行为依赖时序，存在不确定性。
- 建议：返回明确的 409 `SESSION_BUSY` 或 SSE `error`（`RUN_SUPERSEDED`），文案区分“被新请求取代”；或允许并发并串行化消息写入。

### D20（低）429 响应缺少 `Retry-After`

- 复现：
  - 全局限流：串行突发 320 次 `/api/health`，第 296 次起返回 429 `RATE_LIMITED`；响应头无 `Retry-After`、无 `X-RateLimit-*`。
  - 恢复码限流：独立窗口 12 次 `recover`，第 11 次 429；同样无 `Retry-After`。
  - 并发闸：3 路并发流触发 429 `AGENT_BUSY`（~0.06s），响应头同样无 `Retry-After`。
- 影响：客户端只能自定固定退避；多客户端同时重试会继续撞墙，且在 300/min 窗口下可能长时间 429。
- 建议：在 429 上返回 `Retry-After`（秒，取窗口剩余时间）与稳定的 `X-RateLimit-Limit/Remaining/Reset`，前端按该值退避。

## 10. 复现问题

| 编号 | 复现结论 |
|---|---|
| D7 | 本轮以“流中关闭标签页”模拟客户端断开：服务端将 run 落为 `aborted`，未再出现 `FOREIGN KEY constraint failed`；D7 的“流中 DELETE 会话”路径本轮未重复构造。 |
| D2 | 本轮未重跑上游 5xx 系列；已知 run 停留 running 的问题未再次验证。 |

## 11. 观察项（非缺陷）

1. 同会话并发 stream 的行为在第二轮（2 路均 done）与本轮（6 路互中止）之间不一致，见 D19。
2. 长输出受模型单次输出上限影响（120 行需求只回了 30 行），前端“长会话滚动/虚拟化”未真正压到溢出；需用可控长流 mock 或预置数据补测。
3. 导出 JSON 无导入能力：产品当前以“恢复码”跨设备恢复，JSON 仅作留档；需求若含“导入/往返”，属于能力缺口而非本次缺陷。
4. Electron 单测中的 Windows 路径夹具在 Linux 失败，属测试可移植性问题，不影响 Windows 产物。
5. 恢复码 10/min 与全局 300/min 都挂在 `/api` 前缀：全局窗口耗尽时，恢复码请求会先被全局 429 拦截，业务级限流不可观测（见 §3.4）。

## 12. 清理与恢复

- 数据库清理（`cleanup.cjs`，删除 `created_at >= 2026-12-03T13:20:00Z` 的本轮会话）：
  - 清理前：24 会话 / 41 run / 65 judge_run / 494 judge_verdict / 101 policy_injection / 50 消息 / 8 tool_call / 6 tool_result / 8 审批。
  - 删除：21 会话、38 run、62 judge_run、494 judge_verdict、101 policy_injection；孤儿 tool_result 0。
  - 清理后回到基线：**3 会话 / 3 run / 3 judge_run / 6 消息 / 0 审批**；`PRAGMA integrity_check = ok`，`foreign_key_check` 为空。
- 工作区：`server/workspace` 下无本轮 `r3-*` 文件，`.artifacts` 为空；仅保留既有的 `.codelens/health-probe`。
- 进程：停止 mock LLM（`:18086`）与残留等待/日志进程；测试数据与临时脚本仍只在 `/tmp/r3`。
- 主实例：停止日志辅助进程时原服务（PID 13805）一并退出，已用相同的 `node dist/app.js`（工作目录 `server/`、沿用 `.env`）重启为 **PID 28855**。
  - 重启后 `/api/health` 正常：`status=ok`、`db.ok=true`、36 表、MCP 0/0、沙箱可写；DB 953KB，WAL 仍为 3.94MB（SQLite 复用不截断，属正常）。
