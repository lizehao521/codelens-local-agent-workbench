# A-4.3 裁决报告：L2 四段全量审计（routes / controllers / services / repositories）

- 日期：2026-11-29
- 架构层：L2 API 代理层四段（本轮一次性审完）
- 派单模式：零工具调用（源码贴进任务书，A/B 均 toolCalls=0，未撞 429）
- 实例：A=8080（独立 DB `codelens-a.db`）/ B=8081（默认 DB）
- 推送 commit：`2b4789b`
- 全量验收：`EXIT=0`，242 测试文件全过、krsi 10/10、行数棘轮 670 文件 0 越线、typecheck 通过

## 一、审计范围

| 段 | 重点文件 | 审计目标 |
|---|---|---|
| routes | `routes/index.ts`（114 行） | 23 端点装配、`/rsi` 双挂载、路由遮蔽 |
| controllers | `judge.controller.ts`(378)、`plugins.controller.ts`(294) | deepJudge 凭证/超时/baseUrl、插件 import/toggle |
| services | `recovery.service.ts`(127) | 恢复码扫描、常量时间比较、单次消费 |
| repositories | `judge.repository.ts`(398)、`db.ts` | SQL 参数化、limit 有界、事务完整性 |

## 二、A/B 派单结论（原文 finding 数）

| 实例 | 侧重 | finding 数 | 采纳为真 bug | 驳回/观察 |
|---|---|---|---|---|
| A | controllers + routes | 5（A-1~A-5） | 1（A-5 baseUrl 绕过） | A-1 双挂载、A-2 日志泄露、A-3 toggle、A-4 timeoutMs |
| B | repositories + services | 4（B-1~B-4） | 1（B-1 recover 500 上限） | B-2 事务、B-3 limit 上界、B-4 常量时间无早退 |

## 三、督导裁决（追调用方 + 写真探针）

### ✅ 采纳：A43-A-5（P1）深判 baseUrl 绕过 → SSRF + key 泄露

- **证据**：`judge.controller.ts:266` 原为 `if (!allowClientKey && credentials)`，仅拦 `credentials` 对象；顶层 `body.baseUrl` 经 `asString(body.baseUrl)` 独立进入 `judgeDeep`。
- **攻击链**：运维设 `JUDGE_DEEP_ALLOW_CLIENT_KEY=0`（意图「只认服务端 key」），攻击者不带 `credentials`、只传顶层 `baseUrl=http://evil/`，拦截不触发 → `judgeDeep` 内 `apiKey = clientKey || serverKey`，clientKey 空则用**服务端 key**，发往攻击者端点。
- **追调用方确认**：`hostOf(baseUrl)` 在 `judge.service.ts` 仅用于指纹记录（写入快照），**无任何白名单校验**；`assessDeep` 真用该 baseUrl 发请求。漏洞成立。
- **红基线**：`a43-deep-judge-baseurl.candidate.ts` A43-A-5a 返回 200（预期 400），`fake.requests` 非空。
- **修复**：拦截条件改为 `if (!allowClientKey && (credentials || asString(body.baseUrl)))`，单行 net-0（judge.controller.ts 恰在 ceiling 379，零余量，未触棘轮）。

### ✅ 采纳：A43-B-1（P1）恢复码只扫最近 500 会话 → 老会话永久无法恢复

- **证据**：`recovery.service.ts` 原 `this.sessions.list(500, 0)`；真实仓储 `list(limit,offset)` 按 `updated_at DESC LIMIT ? OFFSET ?` 排序。
- **失败场景**：会话超 500 且目标会话较旧时，带恢复码的目标会话永不在扫描集内 → 用户无法找回；攻击者可批量建会话把目标挤出前 500（DoS）。
- **追调用方确认**：全库无会话清理/prune 策略（`DELETE FROM sessions` 仅按 id 单条删除），会话数单调增长，触发是时间问题。
- **红基线**：`a43-recovery-scan.candidate.ts` A43-B-1a（第 600 条旧会话）抛 `RECOVERY_CODE_INVALID`。
- **修复**：改为分页扫描 `for (offset=0; ; offset+=500) { list(PAGE, offset); ...; if (items.length < PAGE) break; }`——取满一页才继续，兼容既存忽略 offset 的 FakeSessions（全量验收未破）。

### ❌ 驳回：A43-A-1 `/rsi` 双挂载路径遮蔽

追调用方：rsi-apply 与 rsi-proposals 两个 router 均定义 `GET /proposals/:id`，但两者 handler 代码几乎完全等价（同 `PROPOSALS_DIR`、同 id 长度校验、同 `readFileSync`+`JSON.parse`）。先挂载者遮蔽后者，但结果一致，属重复/死代码，非 correctness bug。→ D-16 观察。

### ❌ 驳回：A43-A-3 `plugins.toggle` 缺存在性校验

A 建议照搬 `remove` 的 `customPlugins.has(id)` 校验。追调用方：前端 `PluginsZone` 对 `BUILTIN_PLUGINS` 也渲染 toggle；内置插件不在 `customPlugins` Map 里，加此校验会**破坏内置插件禁用功能**。修复有害，驳回。→ D-17。

### ❌ 驳回：A43-A-4 deepJudge timeoutMs 无上限

追调用方：`judgeDeep` 内 `clampTimeout(opts.timeoutMs)` 明确钳制到 `[3000, 60000]ms`（默认 20000）。A 未追到下游，误报。→ D-18。

### ❌ 驳回/观察：A43-A-2、B-2、B-3、B-4

- A-2（importJson `console.log(req.body)`）：日志卫生/代码质量问题，非 correctness 红线，本轮不扩大改动面。
- B-2（insertVerdicts 无事务）：深判路径 `judge.service.ts:753` 在 `db.transaction` 内；主 judge 路径属既存设计。→ D-19 观察。
- B-3（tierDistribution/recentDeepRuns limit 仓储层无上界）：上游 `judge.insight → clampLimit` 已钳制。→ D-19 观察。
- B-4（常量时间扫描无早退）：无早退是**刻意设计**（注释明示 scan cost 不得泄露匹配位置），B 自己标 `false_positive_likely: true`。驳回。

## 四、判据与验收

| 判据文件 | 项数 | 红基线 | 修复后 |
|---|---|---|---|
| `candidates/a43-deep-judge-baseurl.candidate.ts` | 3 | 1 FAIL + 2 PASS | 3/3 ✅ |
| `candidates/a43-recovery-scan.candidate.ts` | 3 | 1 FAIL + 2 PASS | 3/3 ✅ |

- 全量验收：`npm run test:acceptance` EXIT=0（242 文件 / krsi 10/10 / 棘轮 670 文件 0 越线 / typecheck 通过）。
- 红线：`tests/`、账本、`tasks.json`、CI 基线/尺子零改动。judge.controller.ts 修复前后均 379 行（ceiling 379）。
- 新判据留 `candidates/`，未 promote 到 CI（promote 需单独授权，D-03）。

## 五、架构覆盖状态

L4 ✅ 3/3 · L3 ✅ 5/5 · **L2 ✅ 2/2（中间件链 A-4.1 空轮 + 四段 A-4.3）** · L1 ⬜ 未开始。

L2 四段审计完毕，下一轮进入 **L1 表现层**（对话区 / 工具时间线 / 设置·工具·MCP 面板）。
