# Codelens RSI/π 本体内核架构扩散全栈递回归（2026-12-05 第二轮）

> goal（用户 2026-12-05 指令）：启动 Codelens 网页版，进行 RSI/π 以本体内核架构扩散全栈工程做递回归；最高授权，Codelens 完成所有候选题；严格按优先级逐项推进，不跳项、不无序并行；每项完成后由 Codelens 做 RSI/π 复核；完整记录处理状态、复核结论、变更依据和待办；全程实时更新；无法解决标注原因与阻塞点；需人工批准环节可自动审核的部分自动推进；督导负责主动守护与记录、自动运行任务。

## 0. 环境基线（2026-12-05 10:36）

| 项 | 读数 | 核对方式 |
|---|---|---|
| 8080 网页版 | 2.75.0 / status=ok / 28 工具 | `GET /api/health` |
| 5173 Vite | 200 在线 | HTTP 探测 |
| 8081 B 实例 | **health FAIL（已停）** | `GET :8081/api/health` |
| Go | 1.27.4（GO_BIN/PATH 用户级持久） | `go version` |
| PortableGit | 2.55.0 + bash 5.3（WorkBuddy 内置，session-only PATH） | `git --version` |
| runtime-view | 未部署（check 按设计 skipped） | `server/scripts/check-runtime-view.mjs` |
| 题集 | 100/100 done；候选 0；ledger 433 行 / verified 100/100 | `node scripts/rsi-tick.mjs` |

## 1. 候选题台账（按优先级）

| 序 | ID | 优先级 | 维度 | 域 | 状态 |
|---|---|---|---|---|---|
| N1 | `b-instance-8081-recovery`（8081 已停，恢复并校验本体内核一致性） | P0 | Update/Act | 环境/架构 | 完成（2.75.0 / 28 工具 / selfcheck pass） |
| N2 | `runtime-view-deploy`（运行期源码视图镜像未部署） | P1 | Update | 架构/镜像 | 完成（385 文件，OK） |
| N3 | `judge-mutation-probe`（探针已存在；修复 mutations 表漂移并验证判别力） | P1 | Judge | 判据内核 | 完成（6/6 KILLED） |
| N4 | `backlog-open-triage-r2`（其余 10 项 open 逐项裁决） | P2 | 工程 | 治理 | 待办 |
| N5 | `fullstack-defect-scan-r41`（前端/后端新真实缺陷） | P2 | Act/Judge | 全栈 | 完成（N5-1 AuditView / N5-2 StatusBadge） |
| N4 | `backlog-open-triage-r2`（其余 10 项 open 逐项裁决） | P2 | 工程 | 治理 | 完成（裁决表 §3） |

## 2. 逐项执行记录

### N2 runtime-view 部署（完成）

- **变更依据**：`server/scripts/check-runtime-view.mjs` 在 `server/workspace/.runtime_view/src` 不存在时按设计 `skipped`；创建目录后 `sync` 从 `server/src` 逐文件复制。
- **处置**：创建 `server/workspace/.runtime_view/src` → `node scripts/check-runtime-view.mjs sync` → `OK: runtime view matches src`；镜像 **385 文件**。
- **验证**：`node scripts/check-runtime-view.mjs` → **exit 0 / OK**；`npm run check:runtime-view` 后续由验收统一复跑。
- **复核结论**：PASS（运行期视图与在线源码一致；不再 skipped）。
- **待办**：无。

### N5-2 StatusBadge 未知 tone 兜底（完成）

- **缺陷**：`client/src/components/common/StatusBadge.tsx` 的 `TONE_CLASS[tone]` 在运行时未知 tone 下为 undefined，className 出现字面 `undefined` 并丢失兜底样式。
- **Codelens 交付**：`TONE_CLASS[tone] ?? TONE_CLASS.muted`；新增 `client/tests/status-badge-unknown-tone.test.tsx`（未知 tone 不得含 `undefined` 且含 `bg-bg-inset`；success/danger 反向对照）。
- **基线红**：修复前 1 failed / 1 passed；实际 className 含 `undefined`。
- **独立复核**：目标 **2/2**；client 全量 **55 文件 / 282 用例** exit 0；`tsc -b` exit 0；`vite build` exit 0；file-size PASS（863 文件）。
- **基线重锚（人执行）**：**509 件**（纳入新判据）。
- **复核结论**：PASS。

### N5-1 AuditView diff 头误分类（完成）

- **缺陷**：`client/src/components/agent/AuditView.tsx:62` 用 `startsWith('+')/('‑')` 分类，统一 diff 的 `+++ b/file` / `--- a/file` / `diff --git` / `index` / `@@` 被误着色为整行增删（与已修 R30 ToolCallDiff 同类，不同组件/数据源）。
- **首次派单**：2026-12-05 10:56（artifact `codelens-arch-n5-1-auditview-diff-1796440412958.sse`）→ **空转**：355.7s 只读探索、0 落盘、无 TASK_RESULT。
- **重派**：N5-1b（`codelens-arch-n5-1b-auditview-diff`），改为精确补丁式：给出 `classifyDiffLine` 全文、测试全文与验证命令，禁止只读探索。
- **状态**：执行中。

## 5. 遗留清仓交给 Codelens / RSI/π（2026-12-05 13:05）

> 用户指令：把遗留与阻塞问题丢给 Codelens，由 RSI/π 去解决。交接单 `docs/agent/RSI-PI-LEGACY-HANDOFF-2026-12-05.md`，处置计划 `docs/agent/RSI-PI-LEGACY-PLAN-2026-12-05.md`。

### A 批（有界，完成）
- **E1 PortableGit**：Codelens 从清华镜像取 `PortableGit-2.56.1.2-64-bit.7z.exe`，自解压到 `server/workspace/.tools/portablegit/PortableGit`；`git 2.56.1.windows.2`、`bash 5.3.20` 实跑可用；**未全局安装、未持久改 PATH**（会话临时可用）。
- **backlog 回写**：`judge-mutation-probe` → done（探针已存在 + 4+2 漂移修复 + 6/6 KILLED）；`agent-loop-e2e-unexec` → resolved-by-codelens（本地 e2e 23/0，CI 门仍归 ci-e2e-fence-gap）。
- **处置计划**：9 项分类：2 auto-now、4 needs-product-decision、1 needs-external、1 frozen；每项含最小下一步/验证口径/阻塞。

### B 批（完成）
- **implement-first-green-fastpath**：核实 `implement-task.ts:153-165` **已存在**完成态快路径（判据绿→finalize→IMPLEMENTED=1→auto-adopt 计数）；backlog 回写 done，未改代码。
- **reissue-no-diagnosis**：新增 `server/scripts/lib/prior-diagnosis.ts`（`loadPriorDiagnosis`：严格任务前缀、按 attempt 数字序取最大、无匹配返回 null）；`self-upgrade-loop.ts` 每题首轮注入上一轮 `diag-<task>-<n>.txt`（跨运行）。判据 `server/tests/self-upgrade/reissue-diagnosis.test.ts` **2/2**；`tsc --noEmit` 0；C0 压行后 `self-upgrade-loop.ts` **975 ≤ 977**；file-size PASS；backlog 回写 done。
- **复核**：baseline **511 件**（自升级循环 + prior-diagnosis + 新判据）；围栏复跑 pass。

### Codelens 额外自主实现：`unexec-third-state`（已纳入裁决）
- 新增 `server/scripts/lib/fence-verdict.mjs`：`exitCodeOf({hasFail,hasUnexec})` → FAIL=1 / UNEXEC=2 / PASS=0；`verdictLine` 明确「未完成，不是通过也不是失败」。
- `server/scripts/check-self-upgrade.mjs` 接入：UNEXEC 计第三态，FAIL 优先；`process.exitCode = exitCodeOf(...)`。
- 判据 `server/tests/self-upgrade/unexec-third-state.test.ts` **3/3**；`tsc --noEmit` 0；file-size PASS。
- 完整 acceptance 复验：**319 文件 / 2884 passed / 0 failed / 0 skipped，ACCEPTANCE_EXIT=0**（含 krsi 10/10 与全部子闸）→ 纳入裁决，backlog 回写 done。

### 剩余 6 项（Codelens 已判定，非代码可独决）
`judge-semantic-layer`、`no-pixel-baseline`、`ci-e2e-fence-gap`、`checkpoint-default-off`（需产品/判据决策）；`dsh-tools-not-installed`（需外部 DSH 宿主）；`rollback-inv2-frozen`（安全红线冻结）。全部已写最小下一步/验证/决策请求，见 `RSI-PI-LEGACY-PLAN-2026-12-05.md`；不伪造通过。

### 清仓最终验收（2026-12-05 13:15）
- 完整 `npm run test:acceptance`（便携 Git 2.56.1 + Go 1.27.4）：**319 文件 / 2884 passed / 0 failed / 0 skipped，ACCEPTANCE_EXIT=0**；krsi 10/10；suite-floor 3/3；task-metadata/tool-contract/file-size（866/866）/runtime-view 全 PASS。日志：`docs/agent/artifacts/acceptance-legacy-2026-12-05.log`。
- backlog：**23 done / 6 open / 1 resolved-by-codelens / 1 adopted / 1 convention**；open 仅剩上表 6 项。
- 围栏：man 重锚 **513 件**（judge=`unexec-third-state.test.ts`、allowed=`scripts/check-self-upgrade.mjs`），复跑 **513/513 零改动 + JUDGE_VERDICT=pass**。
- reviews：**81 行**（bad=0）；含 Codelens 自主实现、backlog 回写、baseline 重锚口径更正。

### Codelens 自主 RSI/π 追加产物（C1–C4）
- **C1 unexec-third-state**：已实现并纳入（见上）。
- **C2 judge-semantic-layer**：`docs/agent/JUDGE-L2-PROPOSAL-2026-12-05.md`（268 行 / 25.8KB，6 节：现状/签字边界/三路线/最小评测集/P0-P2/风险不做）；管线未建，待产品裁决。
- **C3 no-pixel-baseline 试点**：`visual.spec.ts` + win32 快照先落 `client/e2e`，实跑 **1 passed（12.6s）**；因属 needs-product，已移入 `docs/agent/artifacts/pixel-pilot/`，主 e2e 未启用。
- **C4 ci-e2e-fence-gap**：未执行（仅 prompt）；`.github` 未改、未 push，待门禁负责人裁决。
- 详细派单/复核见 `docs/agent/RSI-PI-LEGACY-RUNLOG-2026-12-05.md`。

### D 决策批 + B 红队 + 督导仲裁（2026-12-05 13:40）
- **D 批（Codelens 8080）** 对剩余 6 项作决策并落地可落地部分：`judge-semantic-layer=defer-with-trigger`、`no-pixel-baseline=adopt-gated-pilot`、`ci-e2e-fence-gap=adopt-local-draft`、`checkpoint-default-off=keep-default-off`、`dsh-tools-not-installed=external-unavailable`、`rollback-inv2-frozen=keep-frozen`。产物：决策文档 118 行、gated 像素判据 + 文档、CI 本地草稿、backlog 决策字段。
- **B 红队（8081，group-2，64k）**：overall=FAIL，2 REFUTE（pixel、ci-e2e）。原始 JSON：`RSI-PI-LEGACY-DECISION-REVIEW-2026-12-05.md`。
- **督导仲裁**（`RSI-PI-LEGACY-DECISION-ARBITRATION-2026-12-05.md`）：
  - pixel REFUTE **驳回**：B 把 baseline 513 当成 PNG 字节数；快照 126,407B 字节一致，无 env=1 skipped / env=1 passed 实测成立；
  - ci-e2e REFUTE **采纳**：本地草稿未激活，回退 `open:defer-pending-push`；
  - `judge-semantic-layer`/`dsh` 回退 `open`（defer/external），不把决策冒充实现。
- **最终 backlog**：done 23 / **open 2**（judge-semantic defer、ci-e2e defer-pending-push）/ resolved-by-codelens 4 / dropped-by-user 1 / adopted 1 / convention 1。
- **验证**：acceptance 319 文件 / 2884 passed / 0 failed / 0 skipped；像素默认 1 skipped（exit 0）、env=1 1 passed；baseline **513**、围栏 **513/513 零改动 + JUDGE_VERDICT=pass**；reviews **83 行**。

## 4. 本轮最终状态（2026-12-05 11:36）

- **候选题**：N1（8081 恢复）、N2（runtime-view 部署）、N3（变异探针漂移修复）、N4（backlog 裁决）、N5-1（AuditView diff 头）、N5-2（StatusBadge 未知 tone）**全部完成**；本轮无未处置可执行项。
- **实例**：8080 2.75.0 / 28 工具；8081 **2.75.0 / 28 工具 / judge selfcheck canary=pass**；5173 200。
- **runtime-view**：385 文件镜像，`check:runtime-view` → **OK**（不再 skipped）。
- **变异探针**：4 条初始漂移 + 2 条扩展漂移修复；独立 `--only` **6/6 KILLED**；反向控制 exit 2；语法/行数 PASS。
- **前端修复**：AuditView diff 头 → context（2/2 判据；AuditView 611 ≤ 618）；StatusBadge 未知 tone → muted 兜底（2/2）；client 全量 **55 文件 / 282 用例**、`vite build` exit 0。
- **账本/围栏**：reviews **76 行**（bad=0）；baseline **509 件**；`check-self-upgrade` → **509/509 零改动 + JUDGE_VERDICT=pass**。
- **最终门**：`tsc --noEmit`、C1 元数据、file-size 863/863、manual-drift、runtime-view、`test:krsi` 10/10、suite-floor 3/3、tool-contract 0 违规（28 工具）均实跑 PASS。
- **环境变化**：WorkBuddy PortableGit 已随宿主更新消失（`resources/vendor/PortableGit` 不存在），git 不在 PATH；本轮早前本地 e2e 已以 **23/0** 完成并留证。后续若要跑 clean-only 变异探针/本地 e2e，需重新提供便携 Git（可再装，或等宿主恢复）。
- **剩余阻塞**：见 §3（10 项 backlog 均写明产品/架构/外部宿主/远端权限原因）。

## 3. N4 backlog 裁决（2026-12-05 11:35）

| ID | 裁决 | 依据 / 阻塞点 |
|---|---|---|
| `judge-mutation-probe` | **resolved** | N3：探针已存在；4+2 条 mutations 漂移修复；6/6 `--only` KILLED；反向控制 exit 2。全量 `--dry --dirty` 的 exit 2 是无 git/dirty 下 SKIP 计 envError 的设计行为，不是失能。 |
| `agent-loop-e2e-unexec` | **部分解除 / 阻塞** | 本地 `scripts/e2e.sh` 已实跑 23/0 PASS（含 Playwright）；agent-loop/CI 内 e2e 仍需 CI 流程与真实浏览器宿主，本地无法形成门。 |
| `ci-e2e-fence-gap` | **阻塞** | 需修改 `.github/workflows/*` 并推送远端；推送属需用户确认的外部动作，本轮不自动执行。 |
| `unexec-third-state` | **阻塞** | 判据三态（PASS/FAIL/UNEXEC）语义改造，属判据架构 + 产品口径，非单点缺陷。 |
| `judge-semantic-layer` | **阻塞** | L2 语义判据需模型评估器接入、阈值校准与误判成本评估。 |
| `reissue-no-diagnosis` | **阻塞** | 跨运行重派诊断书的调度链改造（D4 流程），需设计与人批。 |
| `dsh-tools-not-installed` | **阻塞** | 19 个工具需外部 DSH 宿主，不能当 CLI 安装。 |
| `no-pixel-baseline` | **阻塞** | 像素基线政策与基准图基础设施未定；Playwright 可用但不等于视觉回归门。 |
| `checkpoint-default-off` | **阻塞** | 快照默认开启涉及磁盘/性能权衡，需产品决策。 |
| `rollback-inv2-frozen` | **阻塞** | rollback/INV-2 需真实数据 + 人工批准，不支持自动多代回退。 |
| `implement-first-green-fastpath` | **阻塞** | auto-adopt 完成态快路径属 D4 流程改造；需设计「判据已绿不再派 agent」的边界与人批。 |
| `sandbox-root-workspace-trap` | resolved-by-convention | 已在 2026-12-05 沙箱根切换为仓库根时处置（代码默认值 + runtime `.env`）。 |
| `delivery-template-converged-task` | adopted-as-template | 已作为派单模板（具体目标 + 禁读 artifact + 绝对路径）。 |

**N4 结论**：本轮可自动推进的 backlog 项仅 `judge-mutation-probe`（已闭环）；其余 10 项均写明阻塞类型（产品/架构/外部宿主/远端权限），不伪造通过。

### N3 judge-mutation-probe（完成）

- **勘察（督导）**：`scripts/mutation-probe.mjs` **已存在**（185 行，含 `scripts/lib/mutations.mjs` 与 dirty gate），backlog 描述“未实现”已过时；原 N3 派单在发现后已止损 kill，未覆盖探针。
- **基线**：`--dry --dirty` 中 4 个变异体源串 0 命中：`path-jail-traversal`、`code-check-caret-column`、`test-run-target-guard`、`composer-always-workspace`。
- **Codelens 交付（N3b，scripts/ 人所有，attribution=human）**：只改 `scripts/lib/mutations.mjs`，更新上述 4 条的 `from/to`；并修复 dry 中暴露的 `fs-replace-ambiguous`、`fs-read-window-truncated`。未改探针安全约束（clean-only / --dirty 闸 / sha256 还原）。
- **独立复核（督导，逐条实跑）**：`--dirty --only=<id>` 6/6 **[KILLED] exit 0**：4 个修复项 + `ip-form-ipv4-mapped`（server）+ `iteration-view-unexec-label`（client）；反向控制 `--only=no-such-mutation` → **exit 2**；`node --check` 两文件 0；`check-file-size` PASS。
- **口径说明**：全量 `--dry --dirty` 仍 exit 2 **不是漂移**——无 git 时所有靶子都被视为 dirty，非当前任务 allowed 的条目按 SKIP 计入 envError；逐条 `--only` 才是本环境的有效验证模式。`coverage-floor` 等 SKIP 项是 tasks.json 任务 id/allowed 缺省，属治理侧映射，已记录为遗留（不伪报 PASS）。
- **复核结论**：PASS（4 条漂移清零 + 6 条判别力实证 + 反向控制有效）。

### N1 8081 恢复（完成）

- **现状**：8081 无监听，`health` 连接失败；日志尾部为旧进程输出。
- **变更依据**：双实例是本体内核扩散的既有架构（8080 建设者 + 8081 复核者）；8081 不可用会削弱 RSI/π 复核面。
- **处置**：使用既有 `scripts/start-codelens-b.ps1`（PORT=8081 / sandbox=server/workspace / DB=codelens-b.db / group/group@3425 / scheduler off）后台守护启动；首次 `Start-Process` 未起效，第二次以后台 shell 成功。
- **复核（实跑）**：
  - `GET :8081/api/health` → 200，**version=2.75.0**，status=ok，tables=36，sandbox.writable=true；
  - `GET :8081/api/v1/tools` → **28 工具**（与 8080 一致）；
  - `GET :8081/api/v1/judge/selfcheck` → **canary=pass / degraded=false**。
- **复核结论**：PASS（第二实例与 8080 同版本、同工具面、自检健康；沙箱与 DB 按既有双实例设计隔离）。
- **待办**：8081 为后台守护进程（日志 `server/logs/codelens-8081.log`），如需前台窗口可另行拉起；无阻塞。