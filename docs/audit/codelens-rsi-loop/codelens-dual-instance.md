# CodeLens 双开协作（Rsi/π 分工流水线）部署说明

**日期**：2026-11-28
**状态**：架构已验证可行（两实例均 HTTP 200 + native function calling，协作演示已跑通）

---

## 一、结论先行

**能实现，但代码里没有内建协作机制，需要一个外部"信箱协议"来编排。**

开两个进程本身零障碍；真正让它俩"互相配合"的是：
- 共享同一个代码目录和 `.self-upgrade/`（成果交换区）
- 共享同一个 SQLite DB（WAL 模式，支持并发读、单写）
- 用**文件信箱**传递任务卡与判决书（这是本项目缺失的那一层）
- 由派单方（脚本/人）做 A→B 的交接调度

---

## 二、当前部署状态

| 项 | 实例 A（实现者 / π） | 实例 B（审判者 / Rsi） |
|---|---|---|
| 端口 | 8080 | 8081 |
| 后端进程 | `HOST=0.0.0.0 PORT=8080 ... npx tsx src/app.ts` | 同左，PORT=8081 |
| Key | `nvapi-IMOE...`（原 Key） | `nvapi-Odlf...`（新 Key） |
| 模型 | `nvidia/nemotron-3-ultra-550b-a55b` | 同款（可换异构模型） |
| 通道 | 原生 function calling | 原生 function calling |
| DB | 共用 `server/data/codelens.db` | 共用同一个文件 |
| 沙箱根 | `SANDBOX_ROOT=/workspace/codelens-local-agent-workbench` | 同左 |
| 调度器 | 6h 定时 RSI（默认） | 6h 定时 RSI（默认） |

启动命令模板（在 `server/` 下，用 Node 22.23.5）：
```bash
export PATH="/root/.nvm/versions/node/v22.23.5/bin:$PATH"
cd /workspace/codelens-local-agent-workbench/server
AGENT_REASONING_EFFORT=high HOST=0.0.0.0 PORT=8080 NODE_ENV=production SANDBOX_ROOT=/workspace/codelens-local-agent-workbench npx tsx src/app.ts   # A
AGENT_REASONING_EFFORT=high HOST=0.0.0.0 PORT=8081 NODE_ENV=production SANDBOX_ROOT=/workspace/codelens-local-agent-workbench npx tsx src/app.ts   # B
```

前端两个实例都能用（Vite 在 5173，API 代理默认指 8080；要看 B 的界面需改代理或直连）。

---

## 三、协作机制（信箱协议）

在共享目录 `.self-upgrade/collab/` 下：

```
.self-upgrade/collab/
├── inbox/       # 任务卡：派单方写入，实例认领
├── verdicts/    # 判决书：审判者(B)写入
└── archive/     # 已完成任务归档
```

**流程**：
1. 派单方写任务卡 `inbox/TASK-xxx.json`（含 role / assignee / title / handoffTo）
2. 派单脚本 `dispatch2.mjs <port> <key> <model> <taskFile> <logFile>` 把任务书 POST 给指定实例
3. 实例 A（实现者）：改源码 + 写 candidates 判据
4. 实例 B（审判者）：只读源码/判据，写 `verdicts/TASK-xxx.json`
5. 派单方读 verdict，决定 promote / 打回 / 归档

派单脚本位置：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/dispatch2.mjs`

---

## 四、必须知道的坑（不然双开会出事）

| # | 坑 | 说明 / 规避 |
|---|---|---|
| 1 | **RSI 调度器锁是进程内的** | `isRunning`/`inFlight` 是模块变量，两实例各一套、互不可见。默认 6h 定时可能两边同时触发 RSI 循环 → 都想写 `.self-upgrade/`。规避：给 B 设 `RSI_SCHEDULER_INTERVAL_MS` 远大于 A，或只在 A 开调度、B 关掉（见下）。 |
| 2 | **`.self-upgrade/` 无跨进程文件锁** | 两实例同时写 ledger/proposals/gene-pool 会竞争。规避：分工时严格分区写入——A 不碰 verdicts/，B 不碰源码和 candidates/；共享的账本文件由单一实例（A）写。 |
| 3 | **审批令牌不能跨实例** | 令牌用进程内随机 secret 签验。审批 POST 必须打回签发它的那个实例——`dispatch2.mjs` 已保证 approve 端点与 stream 端点同 port。 |
| 4 | **两实例共用一个 DB** | WAL 支持并发读、单写。写竞争时 `busy_timeout=5000` 会等。若要彻底隔离，给 B 设 `AGENT_DB_PATH` 指向另一个文件（但那样就失去 DB 通信能力）。 |
| 5 | **Agent 跑测试会死循环** | 上轮四任务都卡在 "test.run 只认根 tests/、candidates/ 被 vitest 排除"。规避：给 B 的审判任务书里**明令禁止跑测试**，只做静态审阅 + 写 verdict；实测由派单方用 `npm run test:acceptance` 跑。 |
| 6 | **共享源码目录 = 共享写** | 两实例 sandbox 都指向仓库根，理论上 A 能改 B 的文件。靠任务书边界约束 + 事后核对，不靠沙箱隔离。 |

---

## 五、对抗模式 + 思维强度最大化（2026-11-28 新增）

### 5.1 思维强度怎么开到最大

**结论**：CodeLens 前端请求体没有 `reasoning_effort` 字段、`buildChatBody` 也不构造它——所以原生没有"思维强度"开关。但 NVIDIA NIM 接受 `reasoning_effort=high`（实测返回 reasoning_content 思维链）。

**做法**：给 `server/src/providers/openai-compatible.adapter.ts` 的 `buildChatBody` 加了一个 **env 开关**——`AGENT_REASONING_EFFORT`。设了就把 `reasoning_effort` 注入上游请求体，没设则行为完全不变（向后兼容）。
- 改动是**净增 0 行**（内联进已有行），行数棘轮 758/759 达标，typecheck 0 错误。
- 启动两实例时带 `AGENT_REASONING_EFFORT=high` 即开最大档。
- 探针验证：未设→请求体无该字段；设 high→带 `reasoning_effort:"high"`；设 minimal→带 minimal。

### 5.2 对抗模式（避同质化）

不用换慢模型，而是**同模型 + 角色对立**：
- 实例 A = 建设者（π）：产出实现 + 判据
- 实例 B = 红队证伪者（Rsi）：默认 A 有错，主动攻击边界

**对比实测（同一份 `convergence-detector.ts` 实现）**：

| 模式 | 判决 | 产出 |
|---|---|---|
| 确认式审判（TASK-001） | **PASS** | 5 项检查全 ok，无漏洞 |
| 红队证伪（TASK-002） | **BREAK** | 7 个漏洞（2 高危 / 3 中危 / 2 低危）|

红队找到的**高危**：
1. `isFailedTool` 漏判 `timeout/aborted/rejected/skipped` 四种失败态 → 失败轮被当正常轮累加 streak。
2. 空工具列表 `allFailed=false` → 首轮无变化时 `streakCount=1`，threshold=1 直接误判收敛。

还指出判据是"自证式测试"（类型定义含这些状态但用例没覆盖）。这证明对抗模式能有效打破"同模型互相确认"的同质化陷阱。

红队判决：`.self-upgrade/collab/verdicts/TASK-002-redteam.json`

**思维强度证据**：红队任务 reasoning 事件 230+ 个，耗时 68 秒、5.4 万 prompt token，把"混合成功/失败"、"lastChanged 掩盖"、"callId 导致 digest 永变"等边界逐个深挖——high 档确实把推理用足了。

### 5.3 对抗模式的派单约定

红队任务书模板要点（见 `dispatch/adversarial-task.md`）：
- 明确"你是红队，默认实现有错，主动攻击"
- 列攻击清单（假阴/假阳、边界、语义漏判、自证式测试、DoS）
- 产出 verdict 用 `BREAK | HOLD` 而非 `PASS | FAIL`
- 禁止跑测试，只做静态审阅 + 写 JSON

---

## 六、关掉 B 的定时调度（推荐）

如果只想要"B 按需审判、不自己定时跑 RSI"，在 B 的启动命令加环境变量禁用调度。查 env 支持：
- `RSI_SCHEDULER_INTERVAL_MS` 有 1h 下限，不能设 0
- 需确认是否有 `RSI_SCHEDULER_ENABLED` 之类的开关（若无，用超大 interval 规避）

---

## 七、协作演示实测（2026-11-28，全部通过）

1. **连通性 MVP**：B(8081) 派单 → native function calling → `fs.read` 读到共享源码第一行 `/**` → `stop` 收敛，2 万 token，8 秒。
2. **审判任务（端到端）**：B 读取 A 上轮实现的 `convergence-detector.ts` + 两份判据文件，逐项核对 5 个检查点，写出 `.self-upgrade/collab/verdicts/TASK-001.json`，判决 **PASS**；5 万 token，21 秒，`stop` 正常收敛，无审批卡顿、无测试死循环。
3. **最终状态**：两实例均 version=2.32.0、DB 27 表、sandbox 可写；B 的定时调度未触发冲突。

**判决文件内容摘要**：`allFailed` 字段存在、`record()` 失败轮清零 streak、复用失败语义、判据含反向断言、无明显逻辑漏洞 —— 5 项全 `ok:true`。

这证明了路线 1 分工流水线**可行**：A 产出实现 → 共享信箱交接 → B 独立审判并回写结果。之前"红基线没人跑"的缺口，现在有了 B 这个专职验证者的角色位置（跑测试仍建议由派单方执行，避开 Agent 的 test.run 死循环）。

日志位置：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/`

---

## 八、判据 promote 到 CI + 第三实例 C（2026-11-28 晚）

### 8.1 V1/V2/N1 判据 promote 到 CI（tests 红线不动）

对抗闭环留下的缺口：V1/V2/N1 反向断言一直在 `server/candidates/` 草稿态，主 `vitest.config.ts` 的 `exclude: candidates/**` 把它挡在 CI 外；而 `judge-draft-isolation.test.ts` 又把这个 exclude 钉成判据，不能改主配置。用户要求 promote 到 CI 且 tests 红线先留着，故走**独立判据通道**：

| 改动文件 | 内容 |
|---|---|
| `server/candidates/convergence-blind-to-failure-loops.candidate.ts` | 修正 2 条早期断言自身写错：`toolOffset` 被误当轮次编号传 1/2/3（`slice` 切出空数组触发 `hasNoSignal`），改为恒传 0；「混合」条按检测器真实语义重排（失败→成功算一次变化，其后连续无变化轮才累加）。9 条断言现全绿 |
| `server/vitest.ci-guards.config.ts`（新增） | 专用配置：`include` 精确指向该判据、`exclude` 刻意不含 `candidates/**`、maxWorkers=1 |
| `server/package.json` | 加 `test:ci-guards` script |
| `.github/workflows/ci.yml` | server job 加一步 `npm run test:ci-guards` |

**红线核对**：`tests/`、tasks.json、账本、主 `vitest.config.ts` 全部零改动。**验收**：`npm run test:acceptance` EXIT=0（242 文件 / 2424 tests / krsi 门禁 / 套件地板 3/3 / 工具契约 21 / 行数棘轮 670 文件 0 越线）；`test:ci-guards` 9/9 通过。

> 注意：验收必须带 Go 1.25 环境——`PATH=/opt/go1.25/bin:$PATH GOROOT=/opt/go1.25 GOTOOLCHAIN=local`，否则 `test:krsi` 因默认 `GOROOT=/usr/local/go`(1.21) 下载工具链失败（非代码问题）。

### 8.2 第三实例 C = 复验裁决者（8082）

| 项 | 配置 |
|---|---|
| 端口 | 8082 |
| Key | `nvapi-kR-…vj3`（新 key，仅 C 用；明文只经进程 env 传入，用完删除临时文件，request.json 仅留前 12 位脱敏） |
| DB | **共享** `server/data/codelens.db`（与 A/B 同） |
| 模型 / 通道 / 思维 | nemotron-3-ultra-550b-a55b / native / `AGENT_REASONING_EFFORT=high` |
| RSI 调度 | `RSI_CRON="0 0 1 1 *"`（一年一次，规避与 A/B 并发写 `.self-upgrade/`） |

**角色**：C 做独立复验——默认实现有错，读真实源码逐条核对，写 `verdicts/TASK-C-*.json`。把之前"督导人工核实红队结论"自动化。

**关键坑（实测踩到并解决）**：给 C 配**独立 DB**（`AGENT_DB_PATH=codelens-c.db`，空库）时，native function calling 失效——模型退化成把 `fs.read`/`fs.write` 当纯文本吐出来，还幻觉文件内容（数出 23 个 it，实际 9 个）。排查链：裸 API 直连新 key → `finish_reason: tool_calls` 正常；新 key 派给 A(8080) → 3 次真实 tool_call 正常；**只有新 key + C + 独立 DB 失败**。改为共享 DB 后立刻恢复（4 次真实 tool_call + 2 次审批 HTTP 200 + verdict 落盘）。**结论：C 必须共享主 DB，不能独立**；RSI 并发靠超长 cron 规避，不靠 DB 隔离。

**实跑结果**：C 复验 `convergence-detector.ts`，产出 `verdicts/TASK-C-reverify.json`：`verdict=HOLD，V1/V2/N1 全 true`，证据逐条引用行号，与督导人工结论一致——第三实例复验链路打通。

日志：`dispatch/C2-reverify.log`、`dispatch/newkey-on-A.log`（对照实验）、`instance-c2.log`。
