# CodeLens 压力测试报告 · 第四轮（2026-12-03）

> 测试类型：安全与隐私（日志/导出脱敏、CORS/安全头、审批令牌重放、越权遍历）、数据可靠性（备份恢复、迁移/重启、崩溃 WAL）、交互质量（窄屏、无障碍、长会话、i18n/时区）、版本与配置兼容
> 测试对象：本地运行的 CodeLens 2.38.0（生产构建）
> 记录原则：只记录问题，不修改业务代码；脚本与证据放在 `/tmp/r4`，未入库
> 前序结果：[stress-test-round3-2026-12-03.md](./stress-test-round3-2026-12-03.md)（D15-D20）、[stress-test-round2-2026-12-03.md](./stress-test-round2-2026-12-03.md)（D12-D14）、[stress-test-2026-12-03.md](./stress-test-2026-12-03.md)（D6-D11）

## 1. 测试环境与配置

| 项 | 值 |
|---|---|
| 仓库路径 | `/home/trae/repos/codelens` |
| 主实例 | `http://127.0.0.1:8080`（`node dist/app.js`，PID 28855） |
| 临时实例 | `:19557`（安全/UX 数据面，独立 DB）、`:19561`–`:19572`（可靠性/兼容，独立 DB） |
| Node / 浏览器 | Node `v22.23.4`；Chrome `157.0.8103.38`（Playwright 驱动 `/opt/google/chrome/chrome`） |
| 上游 | 主实例 `nvidia` / `thinkingmachines/inkling-2-small`（真实审批）；数据面用 `:18087` 本地 mock |
| CORS 允许源 | 由运行环境注入：`https://solo.trae.ai`、`solo.trae.cn`、`work.trae.ai`、`work.trae.cn`、`vscode-file://vscode-app` |
| 其他 | 全局 `300/min`、恢复码 `10/min`；临时实例将限流调高避免干扰；`MCP servers=0` |
| 证据 | `/tmp/r4/{headers,traversal,traces-legacy,upstream-log,legacy-write,approval-replay,approval-persistence,reliability,compat,ux,ui-perf-i18n}.json`、`*.png`、`logs/` |

方法：

- 安全：临时实例 + 伪造密钥/令牌注入，检查服务端日志、SSE、导出与 API；真实上游跑审批令牌重放/跨审批/篡改。
- 可靠性：独立端口/DB 启停真实 `dist/app.js`；冷/热复制数据库；写入突发中 `kill -9` 后重启与副本恢复。
- 交互：Playwright 真实 Chrome，375/320 窄屏、键盘 Tab、模态焦点、200/800 条消息、`zh-CN/Asia-Shanghai` 与 `en-US/America-New_York` 对比。
- 兼容：仿真旧库（删列 + 删迁移记账）后启动；非法/未知 env；从 `/tmp` 启动；版本与 CHANGELOG 对照。

## 2. 安全与隐私

### 2.1 CORS 与安全响应头

| 用例 | 结果 |
|---|---|
| `Origin: https://evil.example` / `null` | 无 `Access-Control-Allow-Origin`（不放行） |
| `Origin: https://solo.trae.ai` | 反射该源；预检 204，返回 `Allow-Methods/Headers` |
| 凭证 | 无 `Access-Control-Allow-Credentials`（`credentials:false`） |
| Helmet 头 | CSP、HSTS、`X-Frame-Options: SAMEORIGIN`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、COOP/CORP 均在；`X-Powered-By` 已关闭 |
| 缺失项 | 无 `Permissions-Policy`；纯 HTTP 下也下发 HSTS；API JSON 响应无 `Cache-Control: no-store` |

结论：CORS 白名单行为正确，未发现跨源读取；上述缺失项属加固建议（见 §8）。

### 2.2 日志脱敏

| 注入位置 | 是否进入日志 |
|---|---|
| JSON body `apiKey`（创建会话） | 否 |
| 畸形 JSON 中的 `apiKey` | 否 |
| `Authorization` / `X-Api-Key` 请求头 | 否 |
| 上游请求 body 中的 `apiKey`（不可达 custom） | 否 |
| **查询串 `?apiKey=...&recoveryCode=...`** | **是（原文）** |

- 证据：日志中仅有 `GET /api/v1/does-not-exist?apiKey=sk-FAKE-R4-QUERY-SECRET-456&recoveryCode=ABCD2345 404 1ms`。
- `request-log.ts` 记录 `req.originalUrl`，因此任何放在 query 的密钥/恢复码都会落盘；body/header 与错误路径均未泄露。
- 上游连接失败 SSE 含内部地址 `127.0.0.1:18999`，不含 API Key。

### 2.3 导出与 API 脱敏

| 检查 | 结果 |
|---|---|
| `GET /sessions/:id` 是否含 `deviceToken`/`recoveryCode` | 否（仅 session/messages/toolCalls/approvals/usage） |
| `export.md` 是否含设备令牌/恢复码 | 否 |
| 审批 token 是否落库明文 | 否：DB/WAL/SHM 中均未命中，`challenge_token_hash` 与 token 的 SHA-256 一致 |
| 审批 token 是否出现在 `/runs`、`/runs/:id/audit`、详情、导出 | 否 |

### 2.4 审批令牌重放与绑定

| 用例 | 结果 |
|---|---|
| 决策成功后重放同一 token（allow/reject） | 409 `APPROVAL_ALREADY_DECIDED` |
| 决策后 `reissue` / `revise` 旧 token | 409 `APPROVAL_ALREADY_DECIDED` |
| 用会话 A 的 token 决策会话 B 的审批 | 409 `APPROVAL_TOKEN_MISMATCH`；随后各自正确 token 均 200 |
| 篡改 token 一个字符 | 409 `APPROVAL_TOKEN_MISMATCH`；一次失败后正确 token 仍 200 |

结论：重放与跨审批绑定校验有效；D18 的“reissue 返回同一 token”仍未复测（第三轮已记录）。

### 2.5 横向越权与未鉴权数据面

| 用例 | 结果 |
|---|---|
| 无 token / 他人 token / 随机 token 访问会话 detail/usage/export/PATCH/DELETE/recovery-code | 全部 403（会话鉴权正确） |
| 无 token `GET /sessions` | 返回空列表（fail-closed） |
| 无 token `GET /runs?sessionId=<uuid>` | 200，返回 runId/status/summary |
| 无 token `GET /runs/:runId`、`/runs/:runId/audit` | 200，含 `sessionId`、stages、tools（含 `resultSummary`） |
| 无 token `GET /traces`（`OBSERVABILITY_ENABLED=true`） | 200，**列出所有会话的 trace 与 `sessionId`** |
| 无 token `GET /checkpoints?sessionId=`、`/providers`、`/tools`、`/skills`、`/plugins`、`/mcp/servers` | 200 |

- 组合链：`/traces` 泄露 `sessionId` → `/runs?sessionId=` 读取该会话的 run 摘要与工具结果摘要；无需设备令牌。
- 旧会话兼容路径：`device_token_hash` 为 NULL/空的历史会话，`assertOwned` 直接放行。主库 3 个会话中 **2 个** 属此类；在临时库实测无 token `GET` 200、`PATCH` 200、`DELETE` 204。

## 3. 数据可靠性

### 3.1 迁移与重启一致性

| 用例 | 结果 |
|---|---|
| 全新库启动 | 应用 1–13 共 13 条迁移；`integrity_check=ok`；35 张表 |
| 正常重启（SIGTERM → 再启动） | 迁移记账不重复；会话/消息/run 数量与内容保持；详情用原设备令牌仍 200 |
| 仿真旧库（删 `judge_runs.parent_run`、`judge_verdicts.data_json` 及 2/7 记账后启动） | 列被自动补回、版本 2/7 重新记账、原有 1 个会话保留、`integrity_check=ok` |

### 3.2 备份与恢复

| 用例 | 结果 |
|---|---|
| 冷备（SIGTERM 停止后复制 db） | 恢复实例健康；20 会话 / 2 消息 / 1 run 全部一致；原设备令牌可读 |
| 热备（40 路并发建会话期间复制 db+wal+shm） | 恢复实例健康，`integrity_check=ok`，捕获到复制时点的 20 个已提交会话；源库最终 60 个 |
| 能力现状 | 无内置备份/恢复 API 或 CLI；只能手工复制文件，缺少一致性保证与操作文档 |

### 3.3 崩溃与 WAL 恢复

| 用例 | 结果 |
|---|---|
| 写入突发中 `kill -9` | 已返回 201 的 **7** 个会话全部保留（另 1 个基线会话）；其余 53 个请求失败 |
| 重启后 | 健康；`integrity_check=ok`；`foreign_key_check` 空；WAL 1.4MB 正常回放 |
| 崩溃副本恢复 | db+wal+shm 复制到新目录后启动，8 个会话全部存在，`integrity_check=ok` |

结论：已确认提交的数据未丢失、WAL 回放正确、无损坏；可靠性通过。

## 4. 交互质量

### 4.1 移动端 / 窄屏

| 宽度 | 结果 |
|---|---|
| 375×667 | `scrollWidth=375`，无横向溢出；输入框可见；底部 Tab 栏 320 宽正常 |
| 320×568 | `scrollWidth=320`，无横向溢出；侧栏隐藏、底部导航可见（y=518，高 50）；输入框可见 |

### 4.2 无障碍与键盘

| 检查 | 结果 |
|---|---|
| 图标按钮可访问名 | 42 个按钮中缺失 0 个 |
| 输入控件标签 | 3 个输入控件缺失 0 个 |
| 图片 alt | 缺失 0 个 |
| 焦点可见 | Tab 到的按钮均有焦点环（全局 `:focus-visible` box-shadow 生效） |
| 恢复码模态 | `role=dialog`、`aria-modal=true`、`aria-label=保存恢复码`；打开后焦点在内部；连续 12 次 Tab 均未逃逸；Esc 可关闭 |

### 4.3 长会话渲染

| 消息数 | 到末条可见 | 单个长任务 | DOM 节点 | 结论 |
|---|---|---|---|---|
| 200 | 294ms | 166ms | 2088 | 流畅 |
| 800 | 672ms | **510ms** | 7488 | 主线程明显阻塞；无虚拟化/窗口化 |
| 滚动 | 滚动容器 `overflow-y:auto`，`scrollHeight=9450`（200 条），滚到底 0ms | — | — | “跳到最新”存在；未做窗口化 |

### 4.4 国际化与时区

| 项 | zh-CN / Asia-Shanghai | en-US / America-New_York |
|---|---|---|
| `<html lang>` | `zh-CN` | `zh-CN`（不随 locale） |
| `navigator.language` | `zh-CN` | `en-US` |
| 侧栏相对时间 | `刚刚 · 2 条消息` | `刚刚 · 2 条消息`（仍中文） |
| 面板时间示例 | `22:05:39` / `21:57:59` | `9:05:39` / `8:57:59`（时区换算正确） |
| 日期格式 | 未出现 | `12/3/2026`（浏览器默认格式） |

结论：时区换算正确；但无语言切换、`lang` 固定、部分时间固定 `zh-CN`、部分用浏览器默认，格式混用。

## 5. 版本升级与配置兼容

| 用例 | 结果 |
|---|---|
| 包版本一致性 | root/server/client/desktop 均 `2.38.0`，`/api/health.version=2.38.0` |
| CHANGELOG | 最新发布条目 `2.32.0`，无 `2.38.0` 记录 |
| `SCHEMA_VERSION` | 常量仍为 `5`，实际迁移到 `13`；常量未被引用 |
| 非法数值 env（`AGENT_MAX_CONCURRENT=abc`） | 启动退出码 1，报 `Invalid environment configuration...`（fail-fast） |
| 未知 env（`FUTURE_FLAG`/`LEGACY_OPTION`） | 忽略并正常启动 |
| 从 `/tmp` 用绝对路径启动 | 正常（配置/静态目录按包根解析，不依赖 cwd） |
| 布尔非法值（`TRIAL_MODE_ENABLED=maybe`） | 静默按 `false` 处理（无告警）；`on` 为 `true` |

## 6. 新增问题

### D21（中）可观测/运行数据面未鉴权，可经 `/traces` 枚举会话并读取 run 摘要

- 复现（`OBSERVABILITY_ENABLED=true` 临时实例）：
  - 无 token `GET /api/v1/traces` → 200，返回所有会话的 `traceId/sessionId/rootName/status/spanCount/时间`；
  - 用其中 `sessionId` 无 token `GET /api/v1/runs?sessionId=` → 200，返回 runId/status/summary；
  - 无 token `GET /api/v1/runs/:runId`、`/runs/:runId/audit` → 200，含 `sessionId`、stages、tools（`resultSummary`）。
- 同类未鉴权面：`/checkpoints?sessionId=`、`/providers`、`/tools`、`/skills`、`/plugins`、`/mcp/servers`。
- 影响：一旦开启可观测面，任意本机/内网调用方无需设备令牌即可枚举会话并读取运行摘要；`/runs` 面即使在默认配置下也无鉴权（D6 延续）。
- 建议：给运行/轨迹/检查点等数据面加设备令牌或独立管理令牌；`/traces` 至少按 `sessionId` 过滤并要求归属校验；对外部署时默认仅绑定 `127.0.0.1`。

### D22（中）历史会话 `device_token_hash` 为空时完全放行，可被读改删

- 复现：临时库插入 `device_token_hash=NULL` 的会话；无 token `GET` → 200，`PATCH` → 200（标题被改），`DELETE` → 204。
- 现状：主库 3 个会话中 2 个为空哈希；`sessions.controller.ts` 的 `assertOwned` 对空哈希直接 `return`（注释为兼容历史数据）。
- 影响：升级前创建的历史会话只要 UUID 泄露（如 D21 的 `/traces`），即可被任意调用方读取、改名、删除，且不受设备令牌保护。
- 建议：启动/迁移时为历史会话生成并绑定设备令牌（或标记为只读并拒绝写）；至少在空哈希时拒绝除显式“认领”流程外的访问。

### D23（低）请求日志记录完整 URL，查询串中的密钥/恢复码明文落盘

- 复现：`GET /api/v1/does-not-exist?apiKey=sk-FAKE-...&recoveryCode=ABCD2345` → 日志行 `GET ...?... 404 1ms`。
- 根因：`request-log.ts` 使用 `req.originalUrl` 记录路径，未剥离/脱敏 query。
- 影响：客户端若将密钥、令牌、恢复码放在 query（部分网关/调试习惯），会进入 stdout/日志采集。
- 建议：日志只记录 `req.path`（或对 query 做键名白名单/脱敏）；补充针对 `apiKey/token/secret/recoveryCode` 的兜底替换。

### D24（低-中）长会话无虚拟化，800 条消息产生 510ms 主线程长任务

- 复现：注入 200/800 条消息后用真实 Chrome 打开同一会话：
  - 200 条：末条可见 294ms，单个长任务 166ms，DOM 2088；
  - 800 条：末条可见 672ms，单个长任务 **510ms**，DOM 7488。
- 影响：数百至上千条消息的会话首次渲染/切换会明显卡顿；移动端低端机更明显。
- 建议：消息列表窗口化/虚拟滚动（按可视区渲染），或对历史消息分页加载；保留“跳到最新”。

### D25（低）国际化缺失且时间格式混用

- 复现：`en-US/America-New_York` 下 `<html lang>` 仍为 `zh-CN`，侧栏仍显示“刚刚 · 2 条消息”；面板时间正确换算为 `9:05:39`，但日期以 `12/3/2026` 出现。
- 根因：无 i18n 框架/语言切换；相对时间硬编码中文；部分视图固定 `toLocaleString('zh-CN')`，部分使用浏览器默认 `toLocaleString()`。
- 影响：英文环境用户体验不一致；若后续支持多语言，固定 locale 与默认 locale 混用会产生同一页中英/美式日期并存。
- 建议：统一时间格式化入口（显式 locale + 时区策略），并明确产品是否需要语言切换；若需要，引入最小 i18n 字典。

### D26（低）版本/迁移元数据不一致

- 现状：`server/src/repositories/schema.ts` 的 `SCHEMA_VERSION = 5`（未被引用），实际 `schema_migrations` 已到 `13`；`CHANGELOG.md` 最新发布为 `2.32.0`，当前包版本 `2.38.0`，无 2.33–2.38 升级说明。
- 影响：外部工具/运维若读取常量或 CHANGELOG 判断兼容性会被误导；升级说明缺失。
- 建议：删除或同步 `SCHEMA_VERSION`（改为从 `schema_migrations` 读取最大值），补齐 2.33–2.38 的 CHANGELOG。

## 7. 复现问题

| 编号 | 复现结论 |
|---|---|
| D6 | `/runs` 系列仍无鉴权；本轮进一步确认 `/traces` 可作为 `sessionId` 枚举入口（见 D21）。 |
| D15 | CSP 仍为 `script-src 'self' cdn...`（无 inline/nonce/hash），内联主题脚本继续被阻断；本轮未重复做 bundle 拦截实验。 |
| D18 | 本轮未重测活跃任务 `reissue` 的 token/expiry 不变问题。 |

## 8. 观察项（非缺陷 / 加固建议）

1. CORS 白名单来自运行环境注入（含 Trae 各站点与 `vscode-file://vscode-app`），行为正确；`credentials:false`。建议补充 `Permissions-Policy`，并只在 HTTPS 下发送 HSTS。
2. 会话/消息等敏感 JSON 响应没有 `Cache-Control: no-store`；共享终端/代理场景建议补充。
3. 上游连接失败会把内部 `host:port` 写入 SSE `error`/stage（不含 Key），属诊断信息暴露，公网部署可考虑泛化。
4. 配置布尔值非法时静默 `false`（如 `TRIAL_MODE_ENABLED=maybe`），数值非法则启动失败；建议对非法布尔值至少打一条告警。
5. 无内置备份/恢复能力；冷备可靠，热备在本次并发写入中恰好一致，但没有 SQLite backup API/锁，不能承诺任意时刻一致性。
6. 健康检查 `expectedTables=32`，实际 34/36（随功能开关增长），`degraded=false`；当前判定口径可接受，但“表数超出预期”未被显式解释。

## 9. 清理与恢复

- 删除本轮主库 5 个 `r4-*` 会话及其级联数据：5 run、5 judge_run、65 judge_verdict、15 policy_injection；清理后回到基线 **3 会话 / 3 run / 6 消息 / 0 审批**；`integrity_check=ok`，`foreign_key_check` 为空。
- 停止临时实例（`:19557`、`:19561`–`:19572`）与 mock（`:18087`）；端口均已释放。
- 测试脚本、DB 副本与证据仅保留在 `/tmp/r4`，未写入仓库；未修改任何业务代码。
- 主实例 `/api/health` 正常：`status=ok`、36 表、MCP 0/0、沙箱可写。
