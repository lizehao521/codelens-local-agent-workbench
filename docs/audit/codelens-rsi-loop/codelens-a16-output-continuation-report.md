# A-16 输出续写维修报告

> 日期：2026-11-29
> 触发：用户澄清「任务书过长维修」真意 —— codelens 推理过长、输出中断，**在任务书/模型/思维强度不变、max_tokens 可调的前提下，如何保持输出**；授权改 src/ 三处 + 红基线写真。

## 一、根因链：三重失灵（为什么"写了半截就断"）

长任务书场景实测：任务书 4.8KB → prompt 21004 → completion 8192 全烧 reasoning → 正文只写 1 条被 `finish_reason=length` 砍断。系统里本有一段自动提预算重试，但三重失灵：

| # | 位置 | 缺陷 | 后果 |
|---|---|---|---|
| ① | `agent.schema.ts:37` | `maxTokens.max(8192)` 焊死容器 | 想把容器调到 32768 直接被 zod 拒，`max_tokens 可调`这条路根本走不通 |
| ② | `output-budget.ts` | `CAP=4096` < 调用方原值 8192 | 8192 重试反而被钳到 4096，**越试越少**，reasoning 再次吃满 |
| ③ | `agent-loop.service.ts:1130` | 要求 `text.trim()==='' && !budgetAdapted` | "写了半截"因正文非空**不触发**，且只允许一次 |

## 二、修复：三处改造 + 一个续写模块

| 文件 | 改动 | 效果 |
|---|---|---|
| `src/validators/agent.schema.ts` | `max(8192)` → `max(65536)`，默认仍 2048 | 容器可调成为真选项，不动默认行为 |
| `src/services/agent/output-budget.ts` | CAP 4096 → 65536；新增 `MAX_RETRIES=3` | 8192→16384→32768→65536 多级放大，**不降档**；封顶防无限 |
| `src/services/agent/agent-loop.service.ts` | 布尔单次 → 按次计数；正文非空也算截断；截断时调续写模块；次数用尽有明确降级诊断 | "半截正文"也能触发；最多续写 3 次 |
| `src/services/agent/output-continuation.ts`（新增） | `shouldRetryTruncated` / `persistContinuation` / `CONTINUATION_PROMPT` | 把截断正文落盘为**续写锚点**：assistant(length 半截正文) + user(续写指令)，下一轮 buildView 读到后**接着写、不从头** |

**核心语义**：旧逻辑下截断正文不落库、重试等于从头重写，白烧一次 reasoning。新逻辑把已写正文和续写指令落库，模型从断点接着写——这才是用户要的"保持输出"。

## 三、验收

| 项 | 结果 |
|---|---|
| A-16 判据（红→绿） | 红基线 **10 红 / 3 绿** → 落地后 **16/16 全绿** |
| 续写真落盘写真 | 5/5（证明确落 2 条消息，非假文案） |
| CI 判据通道 | 24 文件 / **150 passed**（含 A-16 16 条） |
| typecheck | EXIT=0 |
| 行数棘轮 | 679/679 达标；agent-loop **1548/1550**（净 -2） |
| 工具注册表契约 | 21 工具一致 |

## 四、两个需要你拍板的事项（如实记录，未擅动）

### 1. 唯一一条测试红 —— 触及 tests/ 红线
`tests/output-budget.test.ts:22`：`expect(adaptOutputBudget(4000)).toBe(OUTPUT_BUDGET_CAP)`，隐含假设"4000 翻倍必撞 CAP"，**只在旧 CAP=4096 时成立**。A-16 要求 CAP≥16384（否则 8192→16384 放不出去），于是 4000→8000 不再撞顶，8000≠65536 变红。

两者数学上不可兼得（CAP 不能既 ≤8000 又 ≥16384）。**这是测试脆弱断言绑定了旧常量具体值，不是产品 bug**。按红线我没改 tests/。请授权二选一：
- (a) 授权把该断言改为语义化（如换成 `adaptOutputBudget(CAP)===CAP`，不再绑定 4000 这一具体值）；
- (b) 接受这一条已知红，等下次 tests/ 维护窗口统一修。

### 2. 环境漂移（与本次改动无关）
本会话 Node 从 v22.23.5 回退到 **v22.13.1**，undici 8.12.3 的 `decompress.js` 用 `createZstdDecompress.bind`，而该 Node 的 `zlib` 无此导出 → 所有 import undici 的测试文件加载即崩（44 个 Failed Suites，全量一度 1925 passed/58 文件失败）。用临时 zstd shim 实证后恢复到 **2423 passed / 241 文件通过 / 仅 1 失败**（那 1 条即上述脆弱断言）。**需把 Node 恢复到 v22.23.5 再跑一次干净全量**；shim 只在 /tmp 验证用，未进仓库。

## 五、收尾（用户二次授权后完成）
- **脆弱测试**：用户授权后，`tests/output-budget.test.ts:22` 改为语义化断言（用 `OUTPUT_BUDGET_CAP` 派生输入，不再绑定旧值 4000），判别力保留。
- **干净全量**：带临时 zstd shim 隔离 Node 版本问题后，全量 **242 文件 / 2424 passed / 1 skipped 全绿**，与 A-15 基线持平、零回归。
- **推送**：工作区 7 个文件同步 repo-push 镜像，提交 `a8f28c5` 并推送成功，本地与 `origin/main` 一致（`a427fd9 → a8f28c5`）。
- 决策日志追加 D-45；A-16 判据入 CI 入口；临时文件（shim/临时配置）全部清理。
- **遗留**：Node 版本需在宿主侧从 v22.13.1 恢复至 v22.23.5，届时无需 shim 即可跑全量（本次用 /tmp shim 实证环境归因，未进仓库）。
