# A-4.1 裁决报告 · L2 中间件链（第一轮）

> 轮次：A-4.1（架构分层自底向上，L2 API 代理层第一轮）
> 目标：中间件链（helmet/CSP → CORS → body 限长 → 日志脱敏 → 并发闸 → IP 限流 → 错误统一）
> 模式：A/B 双开零工具派单 → 督导追调用方/写真探针裁决
> **结论：零真 bug，本轮不改代码、不新增判据、不产生 commit。**

## 一、双开派单（零工具模式，均一次成功）

| 实例 | 端口 | 目标 | finishReason | toolCalls | 结论 |
|---|---|---|---|---|---|
| A（建设者） | 8080 | 中间件链整体 | stop | 0 | 5 条 finding（A-1~A-5） |
| B（审判者） | 8081 | 边界条件/时序 | stop | 0 | 5 条 finding（B-1~B-5） |

## 二、督导裁决（追调用方 + 写真探针）——全部驳回

| 编号 | finding | severity(报) | 裁决依据 | 结论 |
|---|---|---|---|---|
| A-1 | trustProxy=false 时限流/并发键聚合为代理 IP | P1 | 追 `config.trustProxy = env.TRUST_PROXY==='true'`——这是**部署配置项**，app.ts 显式开暴露开关。改用 X-Forwarded-For 反而在 trustProxy=false 时可被客户端伪造（安全风险更大）。属部署文档提醒，非代码 bug | 驳回，记 D-15 配置提醒 |
| A-2 | SSE 错误帧 retryable 恒 false 致可重试错误不可重试 | P1 | 追调用方：客户端顶层错误条（`AgentErrorPayload.retryable?`）**不消费**该字段；限流中间件挂在 SSE handler 之前（app.ts:73 vs :66 后路由），RATE_LIMITED 不可能在 headersSent 后从流中途抛出；`retryable:false` 是 P2-13 刻意设计（「unexpected failure never safe to retry blindly」）且既有测试钉死 | 驳回 |
| A-3 / B-4 | 并发闸同步抛错路径漏释放槽位 | P2/P2 | Express 5 对任何 `res.status().json()` 响应必发 `finish`，异常终止必发 `close`；release 绑两个事件且 `released` 幂等。既有 `agent-concurrency.test.ts` 用 `emit('finish')` 验证释放。无泄漏路径 | 驳回 |
| A-4 | takeSlot 先计数后判，被拒请求仍计数致合法用户误伤 | P1 | 这是**标准限流语义**（被拒请求仍计数，防止重试洪峰绕过窗口）；且同一 IP 本就共享配额（限流定义）。`resetAt` 在桶创建时固定，被拒请求不延长窗口。既有 `rate-limit.test.ts` 钉死此行为 | 驳回 |
| A-5 | 256kb body 限长可能截断大消息 | P2 | AgentRequestSchema.message max 32000 字符，256kb≈8.5 万中文字符，充足；注释 P2-11 已说明从 64kb 提至 256kb 的原因 | 驳回（confidence low） |
| B-1 | ZodError 原始消息回显用户输入致泄漏 | P1 | **写真探针实证**：zod 4.6.7 对 string.min/number/enum/object.max 的 `issue.message` 均为约束描述（如 "Too small: expected >=5"、"Invalid option: expected a\|b"），**不含 received 值**。既有测试只回传 path。无泄漏 | 驳回 |
| B-2 | evictOldest 驱逐最快过期桶易被利用挤占合法用户 | P2 | key=`routeName:IP`，攻击者无法伪造大量 IP（除非 trustProxy 配错，见 D-15）；maxTrackedKeys=100000；AUDIT-022 已从「clear 全表」修为有界单桶驱逐。设计合理 | 驳回 |
| B-3 | headersSent 分支写 SSE 帧未保证 Content-Type | P2 | `headersSent=true` 意味着 header 已发送，不可能「在 setHeader 之前」——逻辑自相矛盾 | 驳回 |
| B-5 | recover 双限流顺序致 api 计数虚增 | P3 | 两 limiter key 空间隔离（`api:ip` vs `recovery:ip`）；访问 recover 本就是一次 `/api` 请求，计入 api 配额合理。严格限流独立生效 | 驳回 |

## 三、写真探针证据

- zod 4.6.7 校验文案实测（4 类 validator）均不回显输入值 → B-1 证伪。
- 既有测试套件：`agent-concurrency.test.ts`（finish 释放）、`error-handler.test.ts`（SSE retryable 契约 / ZodError path / 不泄漏原始 message）、`rate-limit.test.ts`（limit 边界 / AUDIT-022 有界驱逐）全部覆盖被质疑行为且语义正确。

## 四、本轮处置

- **代码改动：无**（所有 finding 追调用方后不成立）。
- **判据改动：无**（既有 tests 已充分覆盖，无需新增 candidates 判据）。
- **commit/push：无**（无可提交内容，不制造空提交）。
- 这是自 D1-D5 以来首个「零缺陷」审计轮——说明 L2 中间件链经 AUDIT-021/022、P2-11/12/13 多轮加固后质量已达标。

## 五、待决问题

- D-15（新增）：反向代理部署需在文档明确 `TRUST_PROXY=true`；当前 trustProxy 是显式配置项，代码不改，属运维文档事项。

> 下一步：L2 第二部分「路由/控制/业务/数据四段」，从 controller 层开始。
