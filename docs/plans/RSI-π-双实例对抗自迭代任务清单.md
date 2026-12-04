# RSI/π 双实例对抗自迭代任务清单

> 生成时间：2026-12-01 18:20（守护：CodeArts agent）
> 状态：**第一个 loop 完成·3 题全 failed**；第二个 loop 失败（database is locked）
> 第一个 Codelens 8080 运行 v2.32.0；第二个 Codelens 8081 运行 v2.32.0
> 第一个 RSI/π loop 8099（group/group-2）**完成** 3 题全 failed；第二个 RSI/π loop 8098（codearts/glm-5.3-flash）**失败（database is locked）**

## 0. 派单配置

| 项 | 第一个 Codelens | 第二个 Codelens |
|---|---|---|
| 主服务 | 8080 | 8081 |
| db | data/codelens.db | data/codelens2.db |
| RSI/π loop 端口 | 8099 | 8098（RSI_LOOP_PORT） |
| RSI 模型 | group/group-2 | codearts/glm-5.3-flash |
| base_url | http://127.0.0.1:3425/v1 | http://127.0.0.1:3425/v1 |
| api_key | magpie | magpie |
| 上游验证 | ✅ /models 200 / chat 200 | ✅ chat OK（GLM language model by Z.ai） |

> 用户给的 Python OpenAI 客户端规格（codearts/glm-5.3-flash, magpie, 3425/v1）已用 Node fetch 等价验证通过。

## 1. 任务队列（3 道 pending，全在 Update 维，同靶 update.service.ts）

| # | 题 id | 标题 | 判据 | maxAttempts |
|---|---|---|---|---|
| 1 | update-chain-evidence | r→π' 链路判据：版本变更由判决 r 驱动 | tests/self-upgrade/update-chain-evidence.test.ts | 3 |
| 2 | policy-version-monotonic | π 版本号单调递增 + 回滚留痕 | tests/self-upgrade/policy-version-monotonic.test.ts | 3 |
| 3 | update-inject-budget | 经验注入预算裁剪（不静默丢弃） | tests/self-upgrade/update-inject-budget.test.ts | 3 |

## 2. 实时守护日志

| 时间 | 事件 |
|---|---|
| 18:18 | 验证 codearts/glm-5.3-flash 模型上游可达（chat OK: "Hi there! I'm the GLM language model trained by Z.ai..."） |
| 18:18 | 启动第二个 Codelens 主服务 8081（PORT=8081, AGENT_DB_PATH=data/codelens2.db，background sh_2311cfd4a001ZkVa09WIK7YJQ6） |
| 18:19 | 8081 就绪（health ok, v2.32.0, db ok, sandbox writable） |
| 18:19 | 启动两个 RSI/π loop 对抗运行：8099（group/group-2, sh_2311de3e6001VIMsrG7YQ9nUym）+ 8098（codearts/glm-5.3-flash, sh_2311de7a00010KmtWDuta7k47v） |
| 18:20 | 第一个 loop 8099：preflight 通过，8099 服务启动，update-chain-evidence 基线固定，第 1/3 次派单中 |
| 18:20 | **第二个 loop 8098：FATAL 服务启动即退出（code=1）—— ERR_SQLITE_ERROR: database is locked**；进程退出 |
| 18:26 | 第一个 loop update-chain-evidence attempt 1：344s，判据通过+靶子未改动+判据自证不达标→**FULL_SUITE_RED/agent（#8 复现）** |
| 18:27 | 第一个 loop attempt 2：14s，同围栏→EXPLORATION_ONLY/author ✅（正确） |
| 18:28 | 第一个 loop attempt 3：14s，同围栏→EXPLORATION_ONLY/author ✅；3 次未成立归因分布 {integration:1,spec:2} |
| 18:29 | 第一个 loop policy-version-monotonic：基线固定，第 1/3 次派单中 |
| 18:46 | 第一个 loop policy-version-monotonic attempt 1：441s，目标被改动✅判据✅判据自证✅类型✅→**全量回归红（convergence-detector 边界）**→FULL_SUITE_RED/agent（真回归，归因正确，非 #8）；第 2/3 次派单中 |
| 19:00 | 第一个 loop policy-version-monotonic attempt 2：255s，目标被改动✅判据✅判据自证✅类型✅→**全量回归红（convergence-detector 边界）**→FULL_SUITE_RED/agent（真回归，归因正确）；第 3/3 次 37s 派单完成，围栏中 |
| 19:12 | 第一个 loop policy-version-monotonic attempt 3：37s，目标被改动✅判据✅判据自证✅类型✅→**全量回归红（convergence-detector 边界）**→**EXPLORATION_ONLY/author**（#8 未复现，agent 没跑工具 L3 命中）；3 次未成立 {integration:2,spec:1} |
| 19:12 | 第一个 loop update-inject-budget：基线固定；attempt 1（16s）判据通过+靶子未改动+判据自证不达标→EXPLORATION_ONLY/author ✅；attempt 2（15s）同模式→EXPLORATION_ONLY/author ✅；第 3/3 次派单中 |
| 19:13 | 第一个 loop update-inject-budget attempt 3：17s，同模式→EXPLORATION_ONLY/author ✅；{spec:3} |
| 19:13 | **第一个 loop 汇总：3 题全 failed**——uce {integration:1,spec:2} / pvm {integration:2,spec:1} / uib {spec:3}；8099 DOWN（墙钟到正常退出）；账本 267 行落盘完整 |
| 19:16 | **D1 处理**：loop-service.ts WORK 加 RSI_LOOP_WORK env 覆盖；self-upgrade-loop.ts ROOT 加 RSI_SELF_UPGRADE_ROOT env 覆盖；typecheck ✅ |
| 19:16 | **重新派第二个 loop 8098**（codearts/glm-5.3-flash，RSI_SELF_UPGRADE_ROOT=.self-upgrade2，RSI_LOOP_WORK=.self-upgrade2/loop，sh_2317482c2001mqvQUw7wPcHVKZ） |
| 19:17 | **D1 ✅ 解决**：第二个 loop 8098 启动成功（账本已记 0 题完成=独立 .self-upgrade2 ledger），8098 服务启动，update-chain-evidence 基线固定，第 1/3 次派单中 |
| 19:56 | 第二个 loop 8098 update-chain-evidence attempt 1：86s，判据通过+靶子未改动+判据自证不达标→EXPLORATION_ONLY/author ✅（#8 未复现）；第 2/3 次派单中 |
| 19:58 | 第二个 loop 8098 attempt 2：28s，同围栏→EXPLORATION_ONLY/author ✅；第 3/3 次派单中 |
| 20:06 | 第二个 loop 8098 attempt 3：**480s 超时 SIGTERM 异常退出**（DISPATCH_TIMEOUT=480000ms）；waitForSseDump 等证据 |
| 20:11 | 第二个 loop 8098：waitForSseDump 完成（SSE 缺失→空串），围栏运行中（10688/12648 进程）；8098 HTTP 200 |
| 20:12 | 第二个 loop 8098 attempt 3（第一次）：480s 超时 SIGTERM→**目标被改动✅**判据✅→判据自证不达标→**DISPATCH_TIMEOUT_NO_REPORT/scheduler/不计入Agent**→retry_same |
| 20:12 | 第二个 loop 8098 attempt 3（retry_same 第二次）：27s 正常退出→目标被改动✅判据✅→判据自证不达标；归因中 |
| 20:13 | 第二个 loop 8098 update-chain-evidence 完成：3 次未成立归因分布 {spec:3,infra:1}（attempt 1&2&3retry=EXPLORATION_ONLY/author，attempt 3 第一次超时 DISPATCH_TIMEOUT_NO_REPORT/scheduler→retry_same）；policy-version-monotonic 基线固定，第 1/3 次 15s 派单完成，围栏中 |
| 20:25 | 第二个 loop 8098 policy-version-monotonic attempt 1：15s，判据自证✅判据✅→靶子未改动+全量回归红（convergence-detector）→**EXPLORATION_ONLY/author**（#8 未复现，agent 没跑工具 L3 命中）；第 2/3 次 15s 派单完成，围栏中 |
| 20:30 | 第二个 loop 8098 policy-version-monotonic attempt 2：15s，同围栏 FAIL（靶子未改动+全量回归红）；归因中；第 3/3 次待 |
| 20:31 | 第二个 loop 8098 policy-version-monotonic attempt 2 归因：EXPLORATION_ONLY/author ✅；第 3/3 次 23s 派单完成，围栏中 |
| 20:41 | 第二个 loop 8098 policy-version-monotonic 完成：3 次未成立归因分布 {spec:3}（全 EXPLORATION_ONLY/author ✅，#8 未复现）；update-inject-budget 基线固定，第 1/3 次 36s 派单完成，围栏 FAIL（判据通过+靶子未改动+判据自证不达标），归因中 |
| 20:42 | 第二个 loop 8098 update-inject-budget 第 1/3 次归因：EXPLORATION_ONLY/author ✅；第 2/3 次派单中；墙钟 20:51 到（剩 9min） |
| 20:45 | 第二个 loop 8098 update-inject-budget 第 2/3 次：211s，**目标被改动✅**判据✅→判据自证不达标；归因中；第 3/3 次待；墙钟 20:51 到（剩 6min） |
| 20:47 | 第二个 loop 8098 update-inject-budget 第 2/3 次归因：**FULL_SUITE_RED/agent**（#8 misattribution 复现！目标被改动+判据✅+判据自证不达标，无全量回归红行，却归 FULL_SUITE_RED/agent）；第 3/3 次派单中；墙钟 20:51 到（剩 4min） |
| 20:55 | 第二个 loop 8098 update-inject-budget 第 3/3 次：**480s 超时 SIGTERM 异常退出**（DISPATCH_TIMEOUT=480000ms）；waitForSseDump 等证据中 |
| 21:02 | 第二个 loop 8098 完成：update-inject-budget 第 3/3 归因 DISPATCH_TIMEOUT_NO_REPORT/scheduler/不计入Agent→retry_same；3 次未成立 {spec:1,integration:1,infra:1}；**汇总：3 题全 failed** |
| 21:08 | 任务清单文档创建：`C:\Users\Administrator\Desktop\Codelens\任务清单.md`（双 Codelens 对抗模式任务清单） |
| 21:10 | SSH 密钥对生成（id_github_codelens），公钥给用户去 GitHub 添加；git 不可用阻塞推送 |
| 21:10 | 用户指令：**暂不推送**——任务清单文档留在本地，不推送到 GitHub |

## 3. 问题清单

| # | 问题 | root cause | 处置 | 状态 |
|---|---|---|---|---|
| D1 | ~~第二个 RSI/π loop 8098 启动失败（database is locked）~~ → **已处理** | 两个 loop-service.ts 实例共享同一 `.self-upgrade/loop/loop.db` | 修改 loop-service.ts（RSI_LOOP_WORK env 覆盖 WORK）+ self-upgrade-loop.ts（RSI_SELF_UPGRADE_ROOT env 覆盖 ROOT）；typecheck ✅ | ✅ **已处理** |

## 4. 待处置

1. **D1**：第二个 loop 8098 需要独立 `.self-upgrade` 目录（或 loop-service.ts 支持环境变量覆盖 WORK/loop.db 路径）才能启动——否则对抗无法进行（仅第一个 loop 在跑）
2. 对抗形式由 RSI/π 机制自身演化（用户指令："这个问题丢给 Codelens，让 RSI/π 去解决"）

## 5. 进程/服务状态

| 服务 | 状态 | shellID |
|---|---|---|
| 8080 dev（第一个 Codelens） | 运行 v2.32.0 | sh_2301565c7001PaPZ074cOvpN75 |
| 8081 dev（第二个 Codelens） | 运行 v2.32.0 | sh_2311cfd4a001ZkVa09WIK7YJQ6 |
| 8099 RSI/π loop（group/group-2） | **完成** 3 题全 failed（墙钟到退出） | sh_2311de3e6001VIMsrG7YQ9nUym |
| 8098 RSI/π loop（codearts/glm-5.3-flash） | **重新派**（RSI_SELF_UPGRADE_ROOT=.self-upgrade2） | sh_2317482c2001mqvQUw7wPcHVKZ |

> 守护原则：未执行写 UNEXEC；账本只追加可验证记录；不伪造证据。
> ⚠️ 标记项需人（Codelens 所有者）处置；agent 不自批。