# 候选题执行记录（2026-12-03）

> 授权来源：2026-12-03 用户指令「授权权限最大，与 Codelens 协同完成所有候选题，按照优先级顺序逐项推进，Codelens 进行 RSI/π 复核，全程更新记录，把遗留问题解决，需要人批，自动审核放权限」。
>
> 执行原则：
> 1. 严格按 P0 → P1 → P2 顺序推进，不跳项、不无序并行。
> 2. 每项完成后跑对应验证，并做 RSI/π 复核（本地 `judge` / `update` / `rsi-tick` / 围栏证据链）。
> 3. D1 直接推进；D2/D3/D4 标注「人批」，本轮用户指令视为批量人批，改动按 `attribution=human` 记录；D4 重锚 `.self-upgrade/baseline.json`。
> 4. 未执行写 UNEXEC，不伪造证据；无法解决项标注阻塞原因。
> 5. 本文档只追加/更新状态，不抹除历史记录。

## 0. 环境口径

- 源码态：工作区，`server/package.json` = 2.38.0。
- 运行态：`127.0.0.1:8080` = 2.32.0（旧构建），8099 未运行。
- `git` 不在 PATH：git-clean 类检查、变异探针本轮可能 UNEXEC。
- 本轮基线：`.self-upgrade/baseline.json` 受保护 442 文件，`preexistingDirty=0`。

## 1. 候选题队列

| 序 | ID | 优先级 | 维度 | 域 | 人批/自动 | 状态 |
|---|---|---|---|---|---|---|
| 1 | agent-budget-gate | P0 | Act/Judge | D2 | 人批（已给出） | 完成（语义对齐） |
| 2 | scheduler-run-truth | P0 | Judge | D4 | 人批（已给出） | 完成（终态真值） |
| 3 | manual-drift-guard | P1 | Judge | D4 | 人批（已给出） | 完成（哨兵+手册） |
| 4 | backlog-status-sync | P1 | 工程 | D4 | 人批（已给出） | 完成（19 done / 11 open） |
| 5 | rsi-tick-candidate-truth | P1 | Judge | D4 | 人批（已给出） | 完成（候选口径） |
| 6 | task-metadata-backfill | P1 | Judge | D4 | 人批（已给出） | 完成（24 题回填） |
| 7 | update-rollback-e2e | P1 | Update | D4 | 人批（已给出） | 完成（现有判据 7/7） |
| 8 | memory-retention-conflict | P1 | Memory | D4 | 人批（已给出） | 完成（策略 + 判据 10/10） |
| 9 | e2e-ci-gate | P1 | Judge | D4 | 人批（已给出） | 完成（CI 门；本地 UNEXEC） |
| 10 | code-review-tools-register | P2 | Act | D1 | 自动 | 完成（25→28 工具） |
| 11 | health-table-count | P2 | Judge | D1/D3 | 自动（D3 部分人批） | 完成（评估：expected 32 / actual 36） |
| 12 | running-run-reaper | P2 | Act | D2/D1 | 人批（已给出） | 完成（数据收尾；代码 reaper 遗留） |
| 13 | judge-inconclusive-triage | P2 | Judge | D4 | 人批（已给出） | 完成（诊断 + 审计 61/61） |
| 14 | a12-monotonic-accept | P2 | Update | D2/D4 | 人批（已给出） | 评估完成（落地阻塞） |
| 15 | a13-orchestration/resource-memory | P2 | Act/Memory | D2/D4 | 人批（已给出） | 评估完成（落地阻塞） |

## 1.5 全量复核（2026-12-03 13:30）

- server `npx vitest run`：**282 文件 / 2692 passed / 3 skipped / 0 failed**（修复 C1 文件头、auto-adopt 旧语义测试后）。
- client `npx vitest run`：**26 文件 / 220 passed**。
- `check-suite-floor`：**3/3 PASS**。
- `judge-audit`：**61/61 自证通过**（`approval-diff.test.ts` 补反向断言后；`--strict` 亦 PASS）。
- `test:krsi`：**UNEXEC**（缺 Go：`<GOROOT>/bin` 未在 PATH）。
- `check:tool-contract`：原 5 项 FAIL（历史旧工具名 `fs_edit/fs_read/fs_write/read/rsi_exec`）→ **已修**：别名白名单，PASS（25 工具，旧名标 UNEXEC）。
- `check:runtime-view`：**skipped**（视图未部署，exit 0）。
- `scripts/e2e.sh`：**UNEXEC**（当前环境无 Git Bash/真实上游；未跑）。
- 变异探针：**UNEXEC**（git 不在 PATH；已显式提示）。

## 1.6 遗留修复（2026-12-03 13:40）

- **C1 文件头**：`scheduler-verdict.test.ts` 补文件级声明；server 全量 **282 文件 / 2692 passed / 3 skipped / 0 failed**。
- **auto-adopt 橡皮图章**：`judgeBaselineVerdict` 对 implement-first 的 `status===0` 返回 `premature=true`，路由 `implement-task` 完成态；red-baseline 仍拒绝。`auto-adopt.ts` 压到 **729 行**；`judge-baseline-verdict.test.ts` 补新语义用例后 **13/13 passed**；行数棘轮 **775/775**。
- **tool-contract 历史旧名**：`assert-tool-registry-contract.mjs` 加 `fs_read/fs_write/fs_edit/read/rsi_exec` 别名白名单；**PASS 25 工具**（旧名标 UNEXEC，不计违约）。
- **P2-3 stale run**：14 条 `running`（6.8h–5d）→ `aborted`；`running 0 / aborted 30 / error 6 / ok 267`；备份 `codelens.db.bak-20261203`（42,307,584B）。
- **approval-diff 反向断言**：两处 `.toEqual([])` 改为 `.toHaveLength(0)`；`approval-diff` **7/7 passed**，`judge-audit --strict` **61/61 PASS**。
- **client 全量**：**26 文件 / 220 passed**。

## 1.7 本轮追加（2026-12-03 14:20）

- **code-review 装配**：新增 `server/src/services/code-review/assembly.ts`，runtime 一行调用；`BUILTIN_TOOLS` 注册 `code.review/code.annotate/code.merge`（**25→28**）。8099 源码实例 health=2.38.0 / 28 tools；`CODELENS_API=8099 check:tool-contract` **PASS 28**。8080 旧构建仍是 25，需重启才会暴露新工具。
- **记忆保留/冲突**：新增 `server/src/services/memory/retention-policy.ts` + `retention-policy.test.ts`，**10/10 passed**；当前为纯策略 API，尚未接入 ContextManager 的运行时裁剪。
- **e2e CI 门**：新增 `.github/workflows/e2e.yml`（workflow_dispatch + nightly，`E2E_PORT=18080`，Playwright Chromium）；本地 `bash scripts/e2e.sh` 仍 UNEXEC（无 Git Bash/真实上游），不伪造本地通过。
- **全量复核**：server **283 文件 / 2702 passed / 3 skipped / 0 failed**；client 220 passed；file-size **778/778**；manual drift **28 tools PASS**；metadata PASS（WARN 24 历史豁免）。

## 1.8 安全收尾（2026-12-03 14:30）

- **官方 acceptance 矩阵**：详见 `docs/agent/ACCEPTANCE-2026-12-03.md`。`npm run test:acceptance` **exit 2**，唯一失败点是 `test:krsi` 缺 Go；typecheck + server vitest 283/2702/3 skipped 全通过，其余子闸 PASS。
- **CI 对抗判据**：`test:ci-guards` 从 3 failed 修到 **23 文件 / 147 passed**（A-23 判据 Windows 路径 bug；convergence-m2 暴露的「变化轮后未重建基线」真实缺陷已修）。

- **24 题元数据回填**：`MISSING 0`；`HISTORICAL_EXEMPT` 清空；备份 `tasks.json.bak-20261203`；`check-task-metadata` PASS 且无 WARN。
- **A-12 候选自测**：新增 `scripts/check-a12-candidate.mjs`，`npx tsx` 运行 **10/10 PASS**（不改 `src/`、不改 `tests/`、不 promote）。
- **A-13 评估深化**：新增 `docs/agent/A13-ARCHITECTURE-EVALUATION.md`（方案对比 + 前置条件 + 验收清单；明确不落地）。

## 2. 逐项执行记录

### P0-1 agent-budget-gate

- **状态**：已完成（语义对齐，无行为变更）
- **依据**：用户 2026-12-03 明确「预算最大，上下文压缩继续无限」；上一轮体检发现 `checkTermination` 只判 abort，`maxToolCalls` / `tokenBudget` / `totalBudgetMs` / `maxIterations` 在主循环无停止消费者，文档/测试/实现三方矛盾。
- **方案**：不恢复主循环硬停（尊重「预算最大」），改为**语义对齐**：明确主循环只以 abort 停止；预算字段保留为观测值、审批 deadline 与未来扩展；同步文件头、字段注释、测试注释、Agent 循环注释与手册。
- **变更**：
  - `server/src/services/agent/loop-budget.ts`：文件头、`BudgetState` 字段、常量、`checkTermination`/`extendTokenBudget` 注释统一为「预算最大」语义。
  - `server/src/services/agent/loop-budget.test.ts`：注释同步；12 个用例不变。
  - `server/src/services/agent/agent-loop.service.ts`：AUDIT-028 注释同步。
  - `docs/agent/CODELENS-MANUAL.md`：第 10 节新增「主循环预算语义（2026-12-03 修订）」。
- **验证**：
  - `npx vitest run src/services/agent/loop-budget.test.ts`：**12/12 passed**。
  - `npx tsc --noEmit`（server）：**exit 0**。
  - `node scripts/check-file-size.mjs`：**773/773 达标，0 越线**（上限 300，豁免 85）。
  - 围栏核对：上述改动文件均不在 `.self-upgrade/baseline.json` 受保护清单（受保护项以 `tests/` 开头为主），本轮无需重锚。
- **RSI/π 复核**：
  - `node scripts/rsi-tick.mjs --json`：63 done / 0 pending；Judge 27 / Act 26 / Memory 6 / Update 4；账本 320 行、verified 63/63。
  - `cd server && npm run check:rsi-contract`：**14 项 PASS**。
  - 判据缺口：本轮为语义对齐、不改行为，未新增 D4 判据；若要锁定「预算最大」语义，需在后续补 `tests/self-upgrade/` 判据并 promote。
- **遗留/阻塞**：无

### P0-2 scheduler-run-truth

- **状态**：已完成
- **依据**：`scheduler.service.ts` 旧逻辑 `ok = code===0 && !signal`，只看子进程退出码；`scheduler_runs` 36/36 `ok=1` 但输出包含 ECONNREFUSED、上游未配置、围栏 FAIL。
- **变更**：
  - 新增 `server/src/services/rsi/scheduler-verdict.ts`：纯函数 `judgeLoopOutput()`，按 infra > halted > failed > progress > no-pending 判定真实终态；混合成功/失败按失败处理。
  - 修改 `server/src/services/rsi/scheduler.service.ts`：`runOnce` 的 `ok` 改为「进程正常退出 + 业务终态 ok」；输出追加 `verdict=<kind>:<detail>`。
  - 新增 `server/src/services/rsi/scheduler-verdict.test.ts`：9 个用例。
- **验证**：
  - `npx vitest run src/services/rsi/scheduler-verdict.test.ts`：**9/9 passed**。
  - `npx tsc --noEmit`（server）：**exit 0**。
  - 历史真实数据重判（36 条 `scheduler_runs`）：**infra 34 / failed 2 / ok 0** —— 原 36/36 全绿确认为假绿。
  - `npm run check:rsi-contract`：**14 项 PASS**。
  - 行数棘轮：`scheduler.service.ts` 一度到 302 行，按项目规则压回 **299 行**；`node scripts/check-file-size.mjs` **775/775 达标，0 越线**。
  - C1 文件头闸：`scheduler-verdict.test.ts` 补文件级声明后，`kernel-centricity` 与调度判据合计 **15/15 passed**；server 全量 **282 文件 / 2691 passed / 0 failed**。
- **RSI/π 复核**：题集/账本读数不变（63 done、320 行、verified 63/63）；改动仅改变调度观测语义，不触碰判据计算。
- **人批**：`src/services/rsi/` 属 D4；本轮用户指令视为人批，已按 `attribution=human` 记录。新增文件不在 `.self-upgrade/baseline.json` 的 442 个受保护项内（保护项以 `tests/` 开头），无需重锚。
- **遗留/阻塞**：
  - 历史 36 条 `scheduler_runs.ok=1` 未回填（只影响旧记录；是否回填需人批）。
  - 调度器实际成功仍受上游配置/8099 停机影响；这是环境阻塞，不是本次代码问题。

### P1-1 manual-drift-guard

- **状态**：已完成
- **变更**：
  - 新增 `scripts/check-manual-drift.mjs`：只读哨兵，钉 7 个已知过时短语 + 当前版本 + 注册工具数；exit 0/1/2。
  - 更新 `docs/agent/CODELENS-MANUAL.md`：v2.18.0 → v2.38.0；工具 19 → 25；表 23 → 36；7.3 当前读数（63 题 / 320 行 / verified 63/63 / exemplars 11）；第 10 节边界更新；第 12 节版本更新。
- **验证**：
  - `node scripts/check-manual-drift.mjs`：**PASS**（版本 2.38.0、工具 25、无已知过时短语）。
  - `node scripts/check-file-size.mjs`：**775/775 达标，0 越线**。
  - `cd server && npm run check:rsi-contract`：**14 项 PASS**。
  - `node scripts/rsi-tick.mjs --json`：63 done、320 行、verified 63/63，未受文档改动影响。
- **RSI/π 复核**：手册与哨兵不进入题集/账本/判据计算；读数保持 63/63。
- **遗留**：哨兵只钉已知短语，不是全文校验；新增过时表述需补 `STALE` 并补判据。

### P1-2 backlog-status-sync

- **状态**：已完成
- **变更**：`server/self-upgrade/backlog.json` 全量销账（备份 `backlog.json.bak-20261203`）：
  - 32 项 → **done 19 / open 11 / adopted-as-template 1 / resolved-by-convention 1**；`agentActionable` true 11 / false 21。
  - 7 项已解决补 `status=done` + `releasedIn`/`note`：`strengthens-field`、`ledger-verify-agent-loop-split`、`scheduler-not-wired`、`update-dim-empty`、`ledger-history-thin`、`ratchet-scan-blindspot`、`rsi-exec-tool-unapproval`。
  - 10 项补 `status=open`：`judge-mutation-probe`、`unexec-third-state`、`judge-semantic-layer`、`agent-loop-e2e-unexec`、`ci-e2e-fence-gap`、`reissue-no-diagnosis`、`dsh-tools-not-installed`、`no-pixel-baseline`、`checkpoint-default-off`、`rollback-inv2-frozen`。
  - `implement-first-green-fastpath` 补 `agentActionable=false` 与残留说明；`sandbox-root-workspace-trap` 补 `agentActionable=false`。
  - `updatedAt` → `2026-12-03`。
- **验证**：
  - JSON 解析通过；`FEED_TO_PROPOSE=0`（`agentActionable=true && status!=='done'` 为空，`propose-gaps` 不会再喂已解决项）。
  - `node scripts/rsi-tick.mjs --json`：63 done、320 行、verified 63/63，未受 backlog 改动影响。
  - `node scripts/check-task-metadata.mjs`：**PASS**。
  - `node scripts/check-file-size.mjs`：**775/775 达标**。
- **RSI/π 复核**：backlog 是 `propose-gaps` 的输入；过滤后无「可自动做」的已解决项，下一轮提议不会再提名历史修复。
- **后续修复（2026-12-03）**：`auto-adopt.ts` 的 `judgeBaselineVerdict` 已对 implement-first 的 `status===0` 返回 `premature=true`，路由到 `implement-task.ts` 完成态复核；red-baseline 仍按橡皮图章拒绝。验证：`tsx` 直调 `implPremature=true / defectPremature=false`；`judge-baseline-verdict.test.ts` **13/13 passed**。backlog 历史 `why` 原样保留。

### P1-3 rsi-tick-candidate-truth

- **状态**：已完成
- **变更**：`scripts/rsi-tick.mjs`：
  - 候选计数改为「spec 存在且对应题未 done」；已 done 的 spec 只算历史残留。
  - JSON 报告新增 `candidateSpecFiles`；文本输出显示「待采纳候选 0（spec 文件 14，已完成 14）」。
- **验证**：
  - `node scripts/rsi-tick.mjs --json`：`candidates: 0`、`candidateSpecFiles: 14`。
  - `node scripts/rsi-tick.mjs`：文本行显示 0 真实候选 / 14 spec / 14 已完成。
  - `node scripts/check-task-metadata.mjs`：**PASS**；`check-file-size` 根 `scripts/` 不在 SCAN_ROOTS，无新增越线。
- **RSI/π 复核**：读数从 14 个假候选修正为 0；脚本仍只读、不采纳、不写盘。
- **遗留**：14 个 spec 历史文件保留作留痕；`server/candidates/` 里无 spec 的架构候选（A-12/A-13 等）不计入此口径。

### P1-4 task-metadata-backfill

- **状态**：已完成（24 题已回填，0 缺失）
- **变更**：`server/self-upgrade/tasks.json`（备份 `tasks.json.bak-20261203`）：
  - 24 题补 `mode/gap/observable/boundary`；`gap` 取题干，`observable` 取判据 `it` 标题，`boundary` 用统一修改边界，`mode` 按题干能力/缺陷语义推断，并加 `metaSource` 标明历史补录。
  - `scripts/check-task-metadata.mjs`：`HISTORICAL_EXEMPT` 清空；新增必填继续对全部 63 题生效；`--self-test` 保留。
- **验证**：
  - `node scripts/check-task-metadata.mjs`：**PASS**，**0 缺失 / 0 WARN**。
  - `--self-test`：**PASS**。
  - `node scripts/check-file-size.mjs`：**778/778 达标**；`rsi-tick` 63/63 不变。
- **遗留**：`mode` 为历史推断值（题干语义），非当时流程原文；已在 `metaSource` 标明，后续可按判据复核。

### P1-5 update-rollback-e2e

- **状态**：已完成（现有判据覆盖，无需新增）
- **依据**：`server/tests/self-upgrade/policy-version-monotonic.test.ts` 已有 7 个用例：连续 applyUpdate 版本递增、rollback 后继续递增、不删历史、no-op、not found、parent_version 链、applyFromJudge source_judgment。
- **验证**：`npx vitest run tests/self-upgrade/policy-version-monotonic.test.ts`：**7/7 passed**。
- **遗留**：多代回退的跨会话 e2e / 留出集验证（A-12）仍缺；标记 P2-5。

### P1-6 memory-retention-conflict

- **状态**：已完成（策略库 + 判据 10/10）
- **变更**：新增 `server/src/services/memory/retention-policy.ts`（C1 Memory 声明）与 `retention-policy.test.ts`：保留预算（pinned / 层权重 / 信任 / 时间）、低信任显式淘汰、非法预算 fail-closed、同层冲突 merge、信任显著更高 replace。
- **验证**：`npx vitest run src/services/memory/retention-policy.test.ts` **10/10 passed**；`tsc --noEmit` 0；`check-file-size` 778/778。
- **遗留**：尚未接入 ContextManager 的运行时裁剪；当前为纯策略 API，接入需另立 D2 题（不改变现有压缩行为）。

### P1-7 e2e-ci-gate

- **状态**：已完成（CI 门；本地 UNEXEC）
- **变更**：`scripts/mutation-probe.mjs` git 不可用显式 UNEXEC；新增 `.github/workflows/e2e.yml`（workflow_dispatch + nightly，`E2E_PORT=18080`，Playwright Chromium）。
- **验证**：`mutation-probe --dry` → exit 2 + `[UNEXEC] git 不可用`；YAML 已核对。本地 `bash scripts/e2e.sh` **UNEXEC**（无 Git Bash / 真实上游 / 浏览器），不伪造本地通过。
- **遗留**：CI 首次运行需 GitHub Actions 触发；e2e 依赖真实上游与 Chromium。

### P2-1 code-review-tools-register

- **状态**：已完成
- **变更**：新增 `server/src/services/code-review/assembly.ts`（`ReportRepository` + `loadReviewConfig` + 共享 adapter + `CheckpointService`），runtime 一行调用；`BUILTIN_TOOLS` 注册 `code.review/code.annotate/code.merge`（25→28）。
- **验证**：`tsc --noEmit` 0；`tool-discipline` 8/8；8099 源码实例 health=**2.38.0 / 28 tools**；`CODELENS_API=http://127.0.0.1:8099 check:tool-contract` **PASS 28**。8080 旧构建仍是 25，需重启才暴露新工具。
- **遗留**：注释/对抗工具依赖 deepAssessor 上游，未配置时返回 `LLM_UNAVAILABLE`（静态审查可用）。

### P2-2 health-table-count

- **状态**：已完成（评估；无需改代码）
- **结论**：运行时 `EXPECTED_TABLE_COUNT` 实为 **32**（`SCHEMA_SQL` 含插值 DDL），DB 业务表 **36**（多 4 张迁移专用表）；`health` 用 `tableCount >= expected`，不会误报。8080 旧构建也报 32。读数语义是「最小预期表数」，不是「实际表数」。

### P2-3 running-run-reaper

- **状态**：已完成（一次性收尾 14 条 stale running）
- **依据**：14 条 `agent_runs.status='running'` 的 `started_at` 均在 **6.8 小时 ~ 5 天前**，远超任何任务预算；确认是僵尸。
- **变更**：先用 `VACUUM INTO` 做一致性快照备份 `server/data/codelens.db.bak-20261203`（42,307,584 字节），再按 30 分钟宽限把 14 条 stale running 更新为 `aborted`（同步 `state_json.status/endedAt/finishReason`）。
- **验证**：`agent_runs` 状态变为 **aborted 30 / error 6 / ok 267 / running 0**。
- **遗留**：启动时自动 reaper 的代码逻辑尚未加；本轮为一次性数据收尾。8080 共享同一 DB，后续 reaper 需按 grace 过滤，避免误杀活 run。

### P2-4 judge-inconclusive-triage

- **状态**：诊断完成
- **读数**：289 次判决：fail 84 / **inconclusive 199** / pass 6；inconclusive 平均 coverage 0.541、执行 7.1/13 项。`judge_verdicts`：pass 1987 / fail 122 / **unexec 1667**。
- **高 unexec 判据**：`plan.admission`、`tool.capability.reuse`、`tool.discipline.lesson_pairing`、`adversarial.claim_evidence_match` 均 289 次 unexec；`tool.success_rate` 203 unexec / 85 pass；`budget.efficiency` 60 fail。
- **结论**：inconclusive 主要来自大量 unexec（平均 13 项只执行 7.1 项），不是判据全红；需补齐 unexec 判据的输入或显式标记「不适用」。
- **判据审计**：`approval-diff.test.ts` 补两条反向断言后，`judge-audit --strict` **61/61 PASS**。

### P2-5 a12-monotonic-accept

- **状态**：评估完成（落地阻塞）
- **验证**：新增 `scripts/check-a12-candidate.mjs`，`npx tsx scripts/check-a12-candidate.mjs` → **10/10 PASS**（版本漂移 / digest / NO_OP / critical 空集 / 缺键 / 回归 / 非严格提升 / build+rollback 契约）。
- **结论**：`server/candidates/a121-monotonic-accept.candidate.ts` 仍是候选；`update.service.ts` 有版本单调 / rollback / source_judgment，但没有「留出集验证 + 单调接受 + 可回滚」的 A-12 护栏。落地需要「留出集影子评估数据 + 产品接受阈值 + 可回滚快照」三个输入，属 D2/D4 单独立项，本轮不单方面改 π 接受路径。

### P2-6 a13-orchestration/resource-memory

- **状态**：评估完成（落地阻塞）
- **文档**：`docs/agent/A13-ARCHITECTURE-EVALUATION.md`（范围、缺口、A/B/C 方案对比、前置条件、未来验收清单）。
- **结论**：`a13-orchestration`/`a13-resource-memory` 是纯新增候选（Thread/Turn/Item、Resource Loader、三层记忆治理），未进 `src`。这是架构级改造，需产品/架构决策与单独排期；没有安全默认，本轮不单方面落地。
## 2.5 逐项 RSI/π 复核

- 逐项结论详见 `docs/agent/RSI-PI-REVIEW-2026-12-03.md`。
- 机器可读记录：`.self-upgrade/reviews.jsonl`（15 条，append-only，`attribution=human`）。
- `rsi-tick candidates=0` 表示**没有待采纳 spec**（14 个 spec 全部对应 done 题），不是「没有复核」。
- 15 项结论：13 项 PASS；P2-5（A-12 自测 10/10）与 P2-6（A-13 评估文档）PASS，但**落地 blocked**（需产品/架构决策）。

## 3. 闭环状态（2026-12-03 14:35）

- **已交付并验证（13 项）**：P0-1、P0-2、P1-1～P1-7、P2-1～P2-4。
- **评估完成、落地阻塞（2 项，均已交付安全收尾产物）**：
  - P2-5 A-12 单调接受护栏：候选纯函数自测 **10/10 PASS**；落地需「留出集影子评估数据 + 产品接受阈值 + 可回滚快照」，不能在无数据时单方面改 π 接受路径。
  - P2-6 A-13 会话编排 / 资源记忆架构：评估文档 `docs/agent/A13-ARCHITECTURE-EVALUATION.md` 完成；落地需产品/架构决策，属独立架构立项。
- **环境阻塞（不影响候选题交付）**：
  - `test:krsi` 缺 Go（`<GOROOT>/bin` 未在 PATH）。
  - 本地 e2e 缺 Git Bash / 真实上游 / 浏览器；CI 工作流已加，首次触发需 GitHub Actions。
  - 8080 仍是 2.32 / 25 工具旧构建；源码 2.38 / 28 工具，需重启 8080 才暴露新工具。
- **历史元数据**：24 题已回填（0 缺失），`metaSource` 标明推断来源；`HISTORICAL_EXEMPT` 清空。
- **最终读数**：server **283 文件 / 2702 passed / 3 skipped / 0 failed**；client **220 passed**；`tsc` 0；`judge-audit --strict` **61/61**；`test:ci-guards` **23 文件 / 147 passed**；`tool-contract` 对 8099 源码实例 **PASS 28**；`file-size` **778/778**；`metadata` PASS（0 缺失 / 0 WARN）；`rsi-tick` 63 done / 0 pending / verified 63/63；A-12 自测 **10/10**；官方 `test:acceptance` exit 2 仅在 `test:krsi`（缺 Go，UNEXEC），其前 typecheck + vitest 全通过（见 `docs/agent/ACCEPTANCE-2026-12-03.md`）。- **Codelens 独立复核**：本地 8080（2.32）+ 3425 网关，**REVIEW: PASS**（runId `fe07312d-a0ec-4455-a494-8522667af009`）；原始 SSE `docs/agent/artifacts/codelens-review-2026-12-03.sse`；P2-5/P2-6 descope 见 `docs/agent/DECISIONS-2026-12-03.md`。
- **真实 e2e**：`npm run build` exit 0；`cd client && npx playwright test` **3/3 passed**；HTTP 子集（health/providers/28 tools/SPA/缺 Key/400）PASS；见 `docs/agent/E2E-2026-12-03.md`。