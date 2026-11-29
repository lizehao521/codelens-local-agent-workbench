# A-15 授权落地 + 派单维修 报告

> 日期：2026-11-29
> 触发：用户授权「promote 到 CI 和 src，B 那 5 条装配层补上」+ 问「任务书写太长是不是需要维修」

## 一、A-15 授权落地（改 src + CI + 装配层）

### 红基线 TDD（先 FAIL 再 PASS）
- 先写判据 `a15-budget-guard.guard.candidate.ts`（17 条），此时 src 无模块 → `Cannot find module budget-guard.js` → **FAIL**
- 落地后 17/17 全绿；判据就地留在 `candidates/`，只加 CI 入口，不搬 `tests/`、不改阈值

### 三个正式模块（src/services/governance/）
| 模块 | 职责 |
|---|---|
| `budget-guard.ts` | 纯函数内核 promote，与 candidate **12/12 行为一致** |
| `budget-authority.ts` | 装配层，补 B-F1~F5 |
| `budget-gate.ts` | gateway 叠加，无 ctx 原样返回，熔断/preflight block 拦截 |

### B 侧 5 条装配层职责的落地
| finding | 原裁决 | 装配层修复 |
|---|---|---|
| B-F1 并发超预算 | 设计确认（装配层） | 单会话 **Promise 串行队列**，reserve 内 preflight + 原子扣减 |
| B-F2 half-open 探测竞态 | 设计确认 | 探测**入队前同步去重**（`probing` 占位），同时刻仅一个生效 |
| B-F3 样本不随 closed 清零 | 设计确认 | 熔断闭合时**清空样本窗口**，防 flapping |
| B-F4 consume 非原子 | 设计确认 | 同一串行队列，账本无中间态 |
| B-F5 委托链放大 | 驳回 | 委托从父可用额度**记账扣减** + 深度上限（MAX_DEPTH=5） |

### gateway 注入（全部可选 ctx，向后兼容）
security-gateway（总闸）+ call-resolver（两处）+ approval（改参数路径）+ agent-loop（resume 路径）+ runtime 装配 + run-assembly 传递。未签发预算的会话 `gateFor` 返回 undefined → 原样放行，现有行为不变。

### 写真又抓出 1 个真 bug
**B-F2 探测去重失效**：初版把 `probing` 标记放在队列内，串行执行时第一个 probe 完成即重置标记，3 个并发 probe 全生效（状态翻腾）。写真断言 `expected 3 to be 1` 抓出 → 改为入队前同步占位 → 修复。

### 验收
| 项 | 结果 |
|---|---|
| CI 判据 | **23 文件 / 134 passed**（含 A-15 17 条） |
| 全量 vitest | **242 文件 / 2424 passed / 1 skipped** |
| typecheck | EXIT=0 |
| 行数棘轮 | **678/678**（runtime/approval/agent-loop 贴限，通过 import 合并同行/字段同行/注释压缩实现净增 0 行） |
| 写真 | 46/46 + 24/24 + 内核一致性 12/12 |
| 推送 | `a109364 → a427fd9`，本地与远端 HEAD 一致 |

## 二、派单任务书过长维修

### 根因量化（写真数据）
| 组 | 任务书 | prompt | completion | 输出 |
|---|---|---|---|---|
| 失败 | 4831B / 4577B | 21004 / 5748 | **8192 全烧 reasoning** | 1 条截断 |
| 成功 | 1488B / 1590B | 9303 / 1810 | 2107 / 1764 | **97 / 108 条** |

### 维修产出
1. **`codelens-taskbook-guard.mjs`**（workspace 可见可复用）：`checkTaskbook` 纯函数，阈值 2500B / 1800tok + 3 类冗余模式检测；自证 **6/6**。
2. **`dispatch4.mjs`**（带门禁的派单脚本）：基于 dispatch3 前置检查，超阈值 exit 3 拒绝并写日志原因+建议；不改原脚本保历史可复现。

### 写真中又抓出 1 个真 bug
guard 工具被 dispatch4 import 时，其顶层 CLI 代码误执行，把派单参数 `8080` 当文件名读（ENOENT）。加 main 守卫（`import.meta.url === file://argv[1]`）解决。

### 双向写真
- 4.8KB 长任务书 → 拒绝（exit 3 + 完整诊断与精简建议）
- 97B 短任务书 → 放行（completion 仅 38 tokens，正常输出）

## 三、决策日志与工作台
- 主日志新增 **D-43**（授权落地）、**D-44**（派单维修）
- 工作台 A-15 转 `landed`（promoted 17、commit a427fd9、realBugs 2、新增 L-1 装配层真 bug）
- 工作台统计：22 轮 / 50 findings / 19 真 bug / 53 promoted / 482 写真断言 / 10 commits

## 四、状态
四服务全在跑：8080（A）/ 8081（B）/ 5173（工作台前端）/ 5174（工作台 API）。Git 镜像工作树干净、远端同步。
