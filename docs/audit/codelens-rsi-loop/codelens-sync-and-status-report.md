# CodeLens 仓库同步与进展总报告

> 生成时间：2026-11-29 20:32 (GMT+8)
> 核查对象：主仓库工作区 `/workspace/codelens-local-agent-workbench`、真相源 repo-push 镜像、推演工作台、散落裁决产物

---

## 一、同步状态核查（核心结论）

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | **逐文件完全一致**（唯一差异：镜像多一个 `.git/` 目录，符合"工作区无 git、镜像为真相源"的既定设计） |
| 镜像 git 工作树 | **干净**，无未提交改动 |
| 镜像 HEAD | `a8f28c5`（A-16 输出续写维修） |
| 镜像 origin/main | `a8f28c5` —— **本地与远端完全对齐** |
| 远端 | `git@github.com:lizehao521/codelens-local-agent-workbench.git`（SSH 正常） |
| 推演工作台 `codelens-evolution-workbench/` | **本地有、仓库无**（29 个源文件，独立子项目）——本次一并合并 |
| 60 份裁决/探针/报告文档 | **散落在 `/workspace` 顶层、仓库无**（508 KB）——本次一并归档 |
| 四服务运行状态 | A 实例 8080、B 实例 8081、工作台前端 5173、后端 5174 —— **4 个 node 进程全部在监听** |

> 一句话：**代码层早就同步了**（`a8f28c5` 全对齐），真正的缺口是推演工作台和裁决产物从未纳入仓库——本报告的合并动作补上这个缺口。

---

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16（16 轮全部完成）

| 阶段 | 轮次 | 交付 |
|---|---|---|
| 基础审计 | A-1 ~ A-11 | 11 轮双层审计，全部写真裁决；真 bug 就地修复，误报全部驳回/降级观察 |
| 架构扩展 | A-12 / A-13 | 单调接受护栏、Harness 分层骨架（谱系→治理→编排→执行 + 资源/记忆分层）；双开对抗互审 + 督导写真 |
| 治理落地 | A-14 | 统一权限契约（契约内核/委托链/决策点/审计链/撤销登记簿），**已授权落地 src** |
| 预算治理 | A-15 | 预算守卫自治 BGA（pre-flight/熔断/委托天花板），**已授权 promote CI + src**，补 B-F1~F5 装配层 |
| 输出维修 | A-16 | 输出截断续写：容器上限 8192→65536、预算放大不降档、截断正文落盘续写锚点，**已授权落地 src** |

### 2.2 落地到 CI/src 的正式模块

- `governance/` 五模块：permission-contract / decision-audit / revocation-registry / contract-gate / contract-authority
- `budget-guard.ts`（内核）+ `budget-authority.ts`（装配层 B-F1~F5）+ `budget-gate.ts`（叠加）
- `output-continuation.ts`（截断续写）+ `output-budget.ts` 扩容
- gateway 叠加与三/四处注入点（call-resolver / approval / agent-loop / runtime / run-assembly），全部**可选 ctx、向后兼容**
- CI 判据入口 24 文件 / 150 passed，含 A-14/15/16 guard（配置第 47/49/51 行）

### 2.3 验收基线（全部实测）

| 项目 | 结果 |
|---|---|
| 全量 vitest | **242 文件 / 2424 passed / 1 skipped**（与基线持平） |
| CI 判据通道 | 24 文件 / 150 passed |
| typecheck | EXIT=0 |
| 行数棘轮 | agent-loop 1548/1550、runtime 483、approval 490，全部达标 |
| 写真探针 | A-14 51/51、A-15 46/46 + 24/24 + 12/12、A-16 16/16 + 写真 5/5 |
| 红线 | tests/（仅 A-16 脆弱断言经单独授权改 1 处）、账本、tasks.json、CI 判据尺子 —— 零越界 |

### 2.4 推演工作台（全栈工程）

- React 19 + Vite 6 + TypeScript 前端（深色看板）+ Express 4 + node:sqlite 后端
- 六视图 + OpsConsole：总览 / 轮次时间线 / 对抗矩阵 / 写真探针 / 编排状态机 / 决策日志
- 10 个 `/api/ops/*` 端点：派单预览 / 任务书生成 / verdict 解析入库 / 候选三态单向棘轮
- 数据来自 26 份真实裁决产物提取（21 轮 / 33 findings / 17 真 bug / 36 promote / 384 写真断言 / 9 commit，非编造）

### 2.5 决策留痕

- `codelens-decisions-log.md` D-01 → D-46（46 条，含全部授权、驳回、观察项、环境归因）
- 6 次关键推送：`9863078 → d11f813 → 1e865b0 → 0d02a77 → 3a4f338 → a109364 → a427fd9 → a8f28c5`

---

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选（红线：需单独授权）

| 候选 | 状态 | 落地前置 |
|---|---|---|
| `a121-monotonic-accept.candidate.ts` | A-12 护栏终版，留 candidates/ | `applyFromJudge()` 两阶段提交需改调用点（超候选边界） |
| `a13-orchestration.candidate.ts` | A-13 谱系/治理/编排层 | 需授权改 agent-loop 调用点 |
| `a13-resource-memory.candidate.ts` | A-13 资源/记忆层 | 需授权接真实 embedding/存储适配器 |

> 其余 50+ 个 candidates/ 文件是历史判据/探针，多数已随 A-1~A-11 promote 进 CI，未入 CI 的按红线保留待授权。

### 3.2 降级观察项（追调用方后判定非 correctness 红线，暂不修）

- D-05 残留锁 30s 超时、D-07 mcp-config 并发写（单实例不可触发）
- D-11~D-16 一批命名/语义/双重挂载观察、D-17/D-18 驳回的误报
- D-19 insertVerdicts 事务边界、D-20 前端 AbortController 竞态（P2 待排期）
- D-24/D-25 A-9 轮 P0 上报（TOCTOU / 模板注入）经探针实证均驳回

### 3.3 环境遗留

- **Node 版本漂移**：本会话从 v22.23.5 回退到 v22.13.1，undici 8.12.3 的 `decompress.js` 用 `zlib.createZstdDecompress.bind`，该 Node 无此导出 → 44 个测试文件加载即崩。已用临时 zstd shim 实证排除代码问题（干净全量恢复 2424 passed），**shim 未进仓库**。宿主侧恢复 v22.23.5 后无需 shim 即可直接跑。
- **GOROOT 冲突**（D-06）：默认 `/usr/local/go`(1.21.4) 与 go1.25 冲突，验收需 `export GOROOT=/opt/go1.25 GO_BIN=/opt/go1.25/bin/go GOTOOLCHAIN=local`，已固化在验收 env。

### 3.4 派单/模型侧顽疾（流程已缓解，未根治）

- 模型对标识符密集结构化输出系统性吞字（D-36）、长任务书 prompt 冲高致 reasoning 烧光输出截断（D-22/D-44）
- 已缓解：摘要式任务书 + 零工具调用 + 输出纪律条款 + `codelens-taskbook-guard.mjs` 门禁（<2KB）
- 根治（A-16）已落地：容器放大 + 截断续写锚点，使被截断输出能"接着写"

### 3.5 本次合并补齐的缺口

- 推演工作台未纳入仓库 → 本次合并为仓库子项目
- 60 份裁决/探针/报告散落 → 本次归档到 `docs/audit/codelens-rsi-loop/`

---

## 四、本次合并与推送

- 合并内容：① 本状态报告 ② 推演工作台完整源码（排除 node_modules/dist/db）③ 60 份裁决产物归档
- 落点：状态报告 → 仓库根目录；工作台 → `codelens-evolution-workbench/`；裁决产物 → `docs/audit/codelens-rsi-loop/`
- 提交号 `38da8e9`（88 文件 / 10709 行插入）；推送后 `HEAD = origin/main = 38da8e9`，工作树干净，本地与远端完全对齐

---

## 五、红线遵守声明

本轮及此前全程遵守既定红线：不改 tests/（A-16 那 1 处经用户单独授权）、不改账本、不改 tasks.json、不改 CI 判据尺子；新判据先入 candidates/；promote 与推送均经单独授权。所有需拍板项已先记录（D-01~D-46）再继续推进。
