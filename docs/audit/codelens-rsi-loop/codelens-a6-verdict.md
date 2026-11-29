# A-6 轮裁决报告 — 待排期并发缺陷（D-04 rate-limit TOCTOU / D-07 mcp-config 丢失更新）

> 督导（仲裁）报告 · 2026-11-29 · 从"待排期"转为正式处理
> 模式：督导写真探针先实证 → A/B 双开提修复方案 → 督导追调用方裁决 → TDD 红基线 → 修复 → 复验 → 全量验收 → 推送

## 一、启动背景

A-5 收官后用户指令"推进"，即处理此前 D-04/D-07 两个"真实但改动面大、降级待排期"的并发缺陷。双开实例已掉线，先重启 A(8080)/B(8081)（独立 DB、关 scheduler），健康恢复后派单。

## 二、督导写真探针（先实证，不采信自报）

| 缺陷 | 探针方法 | 结果 |
|---|---|---|
| D-04 rate-limit TOCTOU | 复刻 withLock：A 拿锁写旧时间戳 → B 判 STALE 抢断重建新锁 → A 的 finally 无条件删锁 | **CONFIRMED**：B 的锁被 A 误删，互斥失效 |
| D-07 mcp-config 丢失更新 | 两独立进程交错 load 旧快照 → 各自 save | **CONFIRMED**：并发 add 后只剩一个 server |
| D-07（单进程） | 同进程两实例串行 add | 未复现（add 同步执行，事件循环不交错） |

## 三、A/B 修复方案

两实例均零工具派单成功（toolCalls=0），方案高度一致：

| 缺陷 | A 方案 | B 方案 | 督导裁决 |
|---|---|---|---|
| D-04 | owner 令牌（pid+随机）+ finally 比对才删锁，risk=low | 同（ownerToken + finally 比对），risk=low | **采纳**：方案正确、低风险、不破坏契约 |
| D-07 | 同步 withLock（Atomics.wait 忙等）包住 add/patch/remove，risk=low | async withLock 包住 add/patch/remove，risk=medium | **不采纳，降级观察**：见下 |

## 四、裁决详情

### D-04 — 采纳并修复 ✅

- **根因**：`withLock` 的 `finally` 无条件 `rmSync(lock)`。持锁者停顿 > STALE_MS(15s) 被抢断后，恢复时误删抢断者新建的锁。
- **修复**（`server/src/providers/rate-limit.ts`）：
  1. 新增导出纯函数 `shouldReleaseLock(ownerToken, currentOwner)`：仅当当前锁 owner 与自己 token 一致（且自己 token 非空）时才允许删除。
  2. `withLock` 拿锁后写入 `owner` 令牌文件；`finally` 读取当前 owner，仅匹配时删锁。
- **追调用方**：`acquireOnce` 持锁仅同步读写时间戳数组（微秒级），新增令牌读写开销可忽略；单进程 `chains` 串行化逻辑不变；正常路径零行为变更。
- **判据**：`candidates/a64-ratelimit-lock-owner.candidate.ts`（4 项）。红基线 4 FAIL（`shouldReleaseLock is not a function`）→ 修复后 4 PASS。
- **行为级复验**：真实复刻抢断场景，A 恢复时 owner=B → 拒绝删锁（B 锁保留）；B 正常结束 → 匹配删锁。修复有效。
- **回归**：既有 `llm-rate-limit.test.ts` + `rate-limit.test.ts` 10 项全过；行数棘轮 670 文件 0 越线（rate-limit.ts 186 行 < 300）。

### D-07 — 降级观察，不修 ⬜

- **实证真实性**：多进程交错确会丢失更新（探针 CONFIRMED）。
- **不修理由（追调用方 + 成本收益）**：
  1. **实际不可达**：`McpConfigStore` 在 `runtime.ts:341` 单实例实例化；add/patch/remove 均为同步方法（`load→改→save` 全同步、无 await），Node 单线程事件循环无法交错。单 server 进程部署下缺陷不可触发，仅"多进程共享同一 config 文件"（桌面态多实例/异常部署）可达，触发条件极窄。
  2. **修复代价大于收益**：A 的同步 `withLock` 用 `Atomics.wait` 忙等，多进程下会阻塞 Node 事件循环（危险）；B 的 async `withLock` 会强迫把 add/patch/remove 从同步改成 async，连锁修改 `mcp.controller.ts` 等所有调用方签名——破坏既有契约、扩大回归面。
  3. 按 D-10~D-20 一贯纪律（真实但触发苛刻、改动面大 → 观察不修），维持观察。
- **状态**：已记录 D-07，待排期（若未来出现多进程共享 config 的部署形态，再以 async 方案整体改造）。

## 五、验收

- D-04 判据：4 FAIL（红）→ 4 PASS（绿）。
- 行为级探针：TOCTOU 修复有效。
- 既有测试：10/10；全量验收：见推送记录。
- 红线：`tests/`、账本、tasks.json、CI 基线/尺子零改动；判据仅留 `candidates/`。

## 六、结论

D-04（rate-limit TOCTOU）已修复并验证；D-07（mcp-config 丢失更新）经成本收益裁决降级观察。两处"真实但低概率"的并发缺陷得到明确处置，不再悬而未决。
