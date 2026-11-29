# A-2.2 轮 · Provider 适配层双开审计闭环

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 本轮：L4 基础设施层第 2 部分 Provider 适配层。A 审 `tool-call-normalizer.ts`（流式 tool-call 累积），B 审 `rate-limit.ts`（跨进程出网限速）。

## 一、双开审计与督导独立探针裁决

A/B 首轮派单均撞上游 429（A 1 toolcall 后、B 3 toolcall 后中断）。按「先记录、继续推进」：
1. 记入 `codelens-decisions-log.md`；
2. 督导写真探针直接驱动源码（不采信自报）；
3. A 换 key-B、B 换 key-A 错峰串行重试，均成功产出结论（done=true）。

A 自报 5 条、B 自报 6 条。督导探针 + 现有测试交叉裁决如下：

| id | 缺陷 | 严重度 | 探针实测 | 裁决 |
|---|---|---|---|---|
| A22-N-1 / A-1 | 多个不同 id 的调用都不带 index 时折叠进 slot 0，id/name 取首个、参数拼接 | high correctness | 2 调用无 index → 输出 1 个 call（`call_A`/`alpha`） | **采纳** |
| A22-N-3 / A-3 | 同一调用字符串分片 + 对象帧并存，对象帧静默丢弃已有参数 | medium correctness | 完整 JSON 分片 + 对象帧 → 只剩对象键 | **采纳** |
| A22-N-4 / A-5 | 缺 id + 非法 JSON 时 `INVALID_JSON` 覆盖 `MISSING_ID`，诊断信息丢失 | low correctness | parseError=`INVALID_JSON`（MISSING_ID 丢失） | **采纳** |
| A22-R-3 / B-1 | 时钟回拨（未来时间戳）使 `now-oldest` 为负，wait 超窗口上限（1 小时→阻塞 1 小时） | medium correctness | `[now+5s]` → wait=65025ms（>60100） | **采纳** |
| A22-B-4 | `RSI_API_RPM=abc` → `Math.max(1,NaN)=NaN` → 限速完全失效 | medium correctness | 代码路径确认（B 对 slice 细节描述有误，核心成立） | **采纳**（low-risk 防御） |
| A22-A-2 | 同 index 后续不同 id/name 产生 hybrid call | — | 现有测试 T3 明确 first-wins 为设计意图 | 驳回（设计取舍） |
| A22-A-4 | 空串合法 vs 数组/标量 INVALID_JSON 不对称 | — | 现有测试 T5/T10 明确该策略 | 驳回（设计取舍） |
| A22-B-2 | 无 t 文件残留锁等 30s 超时 | medium 可用性 | 需崩溃时序、最坏抛错非死锁 | 降级观察，不修 |
| A22-B-3 | STALE 抢断破坏互斥（TOCTOU）：持锁者恢复时 finally 删掉抢断者新建的锁 | critical 并发 | 逻辑成立，但修复需重写锁协议 | **记决定问题 D-04**，本轮不扩大改动面 |
| A22-B-5 | chains Map 内存泄漏 | — | `chains.set(host,next)` 覆盖同 key，Map 大小=host 数有界 | 驳回（误报） |
| A22-B-6 | readTs 未过滤 Infinity | low 防御 | 仅状态文件外部污染触发 | 观察项，不修 |

## 二、TDD 判据与修复

- 判据 `candidates/a22-provider-adapter.candidate.ts`：8 项（4 采纳缺陷红基线 + 4 回归保护 T1/T2/T4/T8）。
- 修复前红基线：**4 FAIL + 4 PASS**（证明缺陷真实、判据有效、既有行为完好）。
- 修复（`tool-call-normalizer.ts` + `rate-limit.ts`，仅 2 源码）：
  - N-1：`accumulate` 增 `resolveIndex`——无 index 时按非空 id 反查/分配槽（idToIndex + fallbackIndex 游标），同一 id 续帧复用槽、不同 id 开新槽；带 index 走标准路径。
  - N-3：`objectArgs` 与字符串分片解析结果合并（对象键优先），不再丢弃；混合模式下不误报 INVALID_JSON。
  - N-4：结构性错误（MISSING_ID/NAME）优先，不被 INVALID_JSON 覆盖。
  - R-3 / B-4：`computeRateWait` 过滤未来时间戳；`LIMIT` 对 NaN/非法值回退默认 40。
- 修复后判据复验：**8/8 绿**；现有相关测试（tool-call-normalizer/rate-limit/llm-rate-limit）**20/20 绿**（重点防 A 历史「修场景搞坏原场景」回归）。

## 三、验收与红线

- **typecheck**：通过。
- **全量验收 EXIT=0**：Node 22.23.5 + GOROOT=/opt/go1.25 环境下完整跑通——242 文件 / 2424 passed、krsi 10/10、套件地板 3/3、工具契约 21、行数棘轮 670 文件 0 越线。本轮发现两个环境坑：shell 默认 v22.13.1 与 undici 8.12.3 不兼容（D-06）；默认 GOROOT=/usr/local/go(1.21.4) 与 GO_BIN=go1.25 冲突，需同时 `export GOROOT=/opt/go1.25`。
- **红线核对**：仅改 2 源码（`tool-call-normalizer.ts` 114→146 行、`rate-limit.ts` 162→165 行）+ 1 新判据；`tests/`、账本、tasks.json、CI 基线/尺子零改动。两文件均 <300 行，符合行数棘轮。

## 四、进度

- ✅ A-2.2 Provider 适配层双开审计 + 督导探针裁决 + 修复 + TDD 判据 + 复验
- ⬜ 推送仓库（闭环收尾）
- ⬜ A-2.3 MCP Client（mcp-manager / config.store / validators；mcp-tool-adapter 已在 E1 审计）
- ⬜ L3 Agent 编排层 → L2 API 代理层 → L1 表现层

> 新判据 `a22-provider-adapter.candidate.ts` 暂留 `candidates/`，未 promote（按惯例需单独授权，见 D-03）。
> 待决问题见 `codelens-decisions-log.md`：D-02 key 轮换、D-03 判据 promote、D-04 锁协议重写、D-05 观察项、D-06 Node 版本流程固化。
