# CodeLens：判据 promote 到 CI + 第三实例复验裁决者

**日期**：2026-11-28 晚
**两件事**：① 把 V1/V2/N1 判据 promote 到 CI（tests 红线不动）；② 开第三个实例 C 作复验裁决者

---

## 一、判据 promote 到 CI（红线保持）

### 约束与难点

- 判据草稿在 `server/candidates/`，主 `vitest.config.ts` 的 `exclude: candidates/**` 把它挡在 CI 外。
- `tests/self-upgrade/judge-draft-isolation.test.ts` 把这个 exclude 钉成判据——不能改主配置把它放进来。
- 用户明确要求 **tests 红线先留着**：判据不搬进 `tests/self-upgrade/`。
- CI 的 server job 跑 `npm run test:acceptance`。

### 做法：独立判据通道（不碰 tests/）

| 文件 | 改动 |
|---|---|
| `server/candidates/convergence-blind-to-failure-loops.candidate.ts` | 修正 2 条自身写错的断言（见下），9 条全绿 |
| `server/vitest.ci-guards.config.ts`（新增） | 专用配置：include 精确指向判据，exclude 不含 `candidates/**`，maxWorkers=1 |
| `server/package.json` | 加 `test:ci-guards` script |
| `.github/workflows/ci.yml` | server job 加一步 `npm run test:ci-guards` |

**判据本身的两处 bug（非实现回归）**：草稿作者把 `buildRoundSignature` 的第 2 个参数 `toolOffset`（语义是「本轮新增工具的起点」）误当轮次编号传 1/2/3。每轮都是全新单工具 state，`slice(1)` 切出空数组 → 触发 `hasNoSignal` → streak 归零，与期望的 1/2/3 冲突。「混合」条还有第二处错：失败轮→成功轮 digest 不同，按检测器语义算「变化」，也应归零。已按真实语义修正并重排，保留覆盖价值。

**红线核对**：改动清单仅 6 项（上述 4 个 + 2 个运行期产物 `.codelens/health-probe`、`data/*.db-shm`）。`tests/`、tasks.json、账本、主 vitest 配置 **零改动**。

### 验收

| 项 | 结果 |
|---|---|
| `npm run test:ci-guards` | 9/9 通过 |
| `npm run test:acceptance` | EXIT=0；vitest 242 文件 / 2424 passed / 1 skipped |
| krsi 门禁 | 通过（套件地板 3/3、C1 元数据、工具契约 21 工具） |
| 行数棘轮 | 670 文件 / 0 越线（上限 300，存量豁免 82） |

> 验收必须带 Go 1.25：`PATH=/opt/go1.25/bin:$PATH GOROOT=/opt/go1.25 GOTOOLCHAIN=local`。否则 `test:krsi` 因默认 GOROOT 是 1.21 而下载工具链失败——环境问题，非代码问题。

---

## 二、第三实例 C：复验裁决者（8082）

| 项 | 配置 |
|---|---|
| 角色 | 独立复验——默认实现有错，读真实源码逐条核对，写 `verdicts/TASK-C-*.json`；把「督导人工核实红队结论」自动化 |
| 端口 | 8082 |
| Key | 新 key `nvapi-kR-…vj3`，仅 C 专用；明文只经进程 env 传入，用完删除临时文件，request.json 仅留前 12 位 |
| DB | **共享主 DB**（见下方坑） |
| 模型 / 通道 / 思维 | nemotron-3-ultra-550b-a55b / native / high |
| RSI 调度 | `RSI_CRON="0 0 1 1 *"` 规避并发写 |

### 踩到并解决的关键坑：独立 DB 会让原生工具调用失效

给 C 配独立空 DB（`AGENT_DB_PATH=codelens-c.db`）时，native function calling 失效：模型把 `fs.read`/`fs.write` 当纯文本吐出，还幻觉文件内容（数出 23 个 it，实际 9 个）。排查证据链：

1. 裸 API 直连新 key → `finish_reason: tool_calls`，真 `tool_calls` 结构 → key 与模型能力正常。
2. 新 key 派给 A(8080) → 3 次真实 tool_call + verdict 落盘 → key、脚本、任务书都正常。
3. 只有「新 key + C + 独立 DB」失败 → 锁定独立空 DB 是根因。
4. C 改共享 DB 重启 → 立刻恢复（4 次真实 tool_call + 2 次审批 HTTP 200 + verdict 落盘）。

**结论**：C 必须共享主 DB，不能独立；RSI 并发靠超长 cron 规避，不靠 DB 隔离。

### 实跑结果

C 复验 `convergence-detector.ts`，产出 `.self-upgrade/collab/verdicts/TASK-C-reverify.json`：

- `verdict = HOLD`，`V1/V2/N1` 全 `true`
- 证据逐条引用行号（V1 失败态白名单 line 13、V2 hasNoSignal line 23/50/92-94、N1 payload 无 callId line 44-48）
- 与督导此前人工结论一致 → 第三实例复验链路打通

**三实例最终状态**：8080(A) / 8081(B) / 8082(C) 全部存活。

---

## 三、诚实缺口

1. 独立 DB 导致工具调用失效的**深层机制未查到源码级根因**（是能力探测降级还是某初始化记录缺失），只确认了现象与规避方法（共享 DB）。若要长期用独立 DB，需另外定位。
2. 新 key 曾以明文出现在对话里；虽已从临时文件删除、request.json 只留脱敏前 12 位，但对话记录本身无法收回——建议轮换一次。
3. CI 的 `test:ci-guards` 依赖判据文件留在 `candidates/`；若将来把同一判据搬进 `tests/`，须删除本通道指向的那份，避免同一断言跑两遍、口径分叉。

---

日志与产物：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/` 下 `C2-reverify.log`、`newkey-on-A.log`、`verify-C*.log`；验收日志 `promote-backup/acceptance2.log`。文档更新：`/workspace/codelens-dual-instance.md` 第八节。
