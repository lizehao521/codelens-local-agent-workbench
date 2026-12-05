# Codelens 功能测试问题记录（2026-12-05）

> 测试对象：运行中的 Codelens 8080（源码运行，进程启动 2026-12-05 00:48:05）+ 前端 vite 5173/5174。
> 方法：黑盒 API 冒烟（`docs/agent/tools/smoke-api*.cjs`、`smoke-fe.cjs`）+ 源码核对（判断「契约」还是「缺陷」）。
> 原则：只记录实跑证据；测试用错 body/路径的不算产品缺陷，标注「测试纠正」。

## 1. 通过项（实跑）

| 项 | 证据 |
|---|---|
| 健康检查 | `GET /api/health` 200；sandbox.writable=true；db.ok=true |
| 工具清单 | `GET /api/v1/tools` 200；**28 个**，名称与手册 §4 一致（含 rsi.exec/fullstack.adapt 等） |
| 会话创建 | `POST /api/v1/sessions {provider,model}` 201；返回 session/recoveryCode/deviceToken |
| 会话列表 | 带 `X-Device-Token` 返回本设备会话（fail-closed 设计见 §3-c） |
| RSI overview | `GET /api/v1/rsi/overview?session=<真实id>` 200，含 judgeRuns/rsiRuns/attributions 等 |
| judge 端点 | `/judge/runs`、`/judge/stats`、`/judge/effectiveness`、`/judge/selfcheck` 全 200 |
| 错误体 | 404/400 均为 `{error:{code,message}}`（NOT_FOUND/VALIDATION_ERROR/SESSION_REQUIRED） |
| 前端（IPv6） | `http://[::1]:5173/` 200、root div 存在；`/api/health` 代理 200 |
| 前端（localhost） | `http://localhost:5173/api/health` 200 |

## 2. 问题项（按可修复性排序）

### P1｜前端 dev server 仅监听 ::1，127.0.0.1 不可达（可用性）

- 证据：`tcp 5173 [127.0.0.1] ERR ECONNREFUSED`；`tcp 5173 [::1] OK`；`localhost:5173` 200。
- 根因：`client/vite.config.ts` 的 `server` 块未设置 `host`，vite 默认 `localhost`，Windows 解析为 `::1`。
- 影响：内置浏览器/外部工具使用 `http://127.0.0.1:5173` 时打不开；与项目「本机优先」入口惯例不一致。
- 修复：`client/vite.config.ts` → `server.host = '127.0.0.1'`（或 `true` 并验证 relay 插件 loopback 限制不失效）。
- 验证：重启 vite 后 127.0.0.1:5173 返回 200 + root div；原 ::1/localhost 行为记录在案。

### P2｜8080 运行态与源码漂移（需重启）

- 证据：`GET /api/health` 响应只有 `db.tables / db.expectedTables`；源码 `health.controller.ts:56` 已含 `actualTables / tableDelta` → 运行进程是旧代码（启动 00:48:05，之后源码有 B2/C1 等改动）。
- 影响：B2（跨运行诊断注入）、C1（围栏三态）等源码改动尚未在运行实例生效；health 读数口径也与源码不一致。
- 修复：重启 8080 服务（守护者执行；用户已授权自动运行）。
- 验证：重启后 health 含 actualTables/tableDelta；tools=28；再跑 smoke-api2。

### P3｜技能库运行态关闭（配置缺失）

- 证据：`GET /api/v1/skills` → `{"enabled":false,"mode":"list","skills":[]}`；`.env` / `server/.env` 均无 `SKILL_LIBRARY_ENABLED`。
- 影响：手册 §6 声称「当前实例已开启，47 条」，实际 0 条；技能匹配能力不可用。
- 修复：`server/.env` 加 `SKILL_LIBRARY_ENABLED=true`，重启；若 DB 无技能行，再按既有导入脚本补 47 条。
- 验证：重启后 `/api/v1/skills` → enabled:true 且 skills 数量 > 0（或记录导入缺口）。

### P4｜手册 §8 与真实契约不一致（文档）

- 证据：
  - 手册写 `GET /api/v1/judge/...` 含「有效性」；真实端点是 `/api/v1/judge/effectiveness`（`server/src/routes/judge.routes.ts:18`），另有 `/judge/runs`、`/judge/stats`、`/judge/selfcheck`、`/judge/insight`；
  - `POST /api/v1/sessions` 必填 `provider/model`（`validators/session.schema.ts:6-7`），手册 §8 未写；
  - `GET /api/v1/rsi/overview` 必带 `?session=`（`rsi.controller.ts:78-81`），手册未写。
- 影响：按手册直接调用会得到 404/400，易被误判为产品故障（本次测试第一轮即踩到）。
- 修复：`docs/agent/CODELENS-MANUAL.md` §8 补全三点。

## 3. 测试纠正（非产品缺陷）

- a. `POST /api/v1/sessions {title}` 400：schema 要求 provider/model；前端 `buildAgentStreamRequest` / `createOnServer` 均会传，契约正确。
- b. `POST /api/v1/agent/stream` 400：缺 provider/model；前端 `lib/agent-request.ts:12-31` 必传，契约正确。
- c. `GET /api/v1/sessions` 无 `X-Device-Token` 返回空：`sessions.controller.ts:63-68` AUDIT-018 fail-closed，设计正确。
- d. `GET /api/v1/judge/validity` 404：真实端点是 `/judge/effectiveness`，测试路径纠正。
- e. `health expectedTables=32 / tables=36`：`EXPECTED_TABLE_COUNT` 由 SCHEMA_SQL 静态计算（`schema.ts:669`），实际含 lazy 建表 4 张；`dbOk` 用 `>=` 判定（`health.controller.ts:36`），不构成失败；重启后 actualTables/tableDelta 可见差值。

## 4. 派单与复核状态

| 项 | 处理方式 | 状态 |
|---|---|---|
| P1 | Codelens 修 `client/vite.config.ts`（`host: '127.0.0.1'`）+ 旧 vite 热重启自动应用 | **已完成**：`127.0.0.1:5173` 200 + root div |
| P2 | 守护者重启 8080（新代码生效） | **已完成**：health 含 `actualTables=36 / tableDelta=4` |
| P3 | 守护者追加 `server/.env` + `import-dsh-skills.ts` 导入 + 重启 | **已完成**：`/api/v1/skills` enabled=true、**50 条** |
| P4 | Codelens 修 `docs/agent/CODELENS-MANUAL.md` §8 | **已完成**：关键词 4/4，file-size/metadata PASS |

### 修复后终验读数（2026-12-05，守护者实跑）

| 项 | 读数 |
|---|---|
| health | 200；version 2.75.0；tables=36 / expected=32 / actual=36 / delta=4；sandbox=true |
| tools | 200；28 个 |
| skills | 200；enabled=true；**50 条**（DSH 导入 46 + 既有 4；手册写 47 为历史读数） |
| sessions | 201，sid 正常返回 |
| rsi/overview | 200（带 ?session=） |
| agent/stream | **200**，SSE 事件 stage/meta/reasoning…（带 X-Device-Token；读前 10 事件即断开，未烧完整轮） |
| 前端 | `127.0.0.1:5173` 200 + root div；`::1:5173` 不再监听（host 固定 IPv4 loopback，预期权衡） |
| 门禁 | file-size 866/866 PASS；check-task-metadata PASS；client tsc exit 0 |

### 测试纠正补充

- `agent/stream` 带 `sessionId` 但不带 `X-Device-Token` → 403：会话越权保护（X2/AUDIT-018 设计）；带令牌后 200。
- 技能数：手册 §6 历史读数「47 条」 vs 本次导入后实际 **50 条**（导入脚本报 46 imported + 2 errors + 既有 4）；以实跑为准，手册读数标注为历史。
