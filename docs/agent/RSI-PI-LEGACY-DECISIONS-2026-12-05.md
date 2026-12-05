# RSI/π 遗留决策批 D 决策文档（2026-12-05）

> 决策主体：Codelens 8080（RSI/π 代理）。依据用户 2026-12-05 授权：将「需人工决策」的遗留项委托 Codelens 决策并落地可落地部分，**不再上报用户等待**。
> 硬约束（全程遵守）：**不 git push / 不 commit、不全局安装、不持久改 PATH、不改冻结安全红线**；所有落盘代码按 `attribution=human`；不改 `tasks.json` / ledger / 判据 / 其它 backlog 条目。
> 上游材料：`RSI-PI-LEGACY-PLAN-2026-12-05.md`、`RSI-PI-LEGACY-RUNLOG-2026-12-05.md`、`JUDGE-L2-PROPOSAL-2026-12-05.md`、`VISUAL-BASELINE-2026-12-05.md`、`CI-E2E-FENCE-DRAFT-2026-12-05.md`、`DSH-EXTERNAL-BLOCKERS-2026-12-05.md`、`CHECKPOINT-DECISION-2026-12-05.md`、`ROLLBACK-INV2-UNFREEZE-PRECONDITIONS-2026-12-05.md`。
> 本文档给出每一项的**明确 decision 词**（不再留 open），并回写 `server/self-upgrade/backlog.json` 终态 `resolved-by-codelens`。

## 0. 决策总览

| # | ID | decision |
|---|---|---|
| 1 | `judge-semantic-layer` | **defer-with-trigger** |
| 2 | `no-pixel-baseline` | **adopt-gated-pilot** |
| 3 | `ci-e2e-fence-gap` | **adopt-local-draft** |
| 4 | `checkpoint-default-off` | **keep-default-off** |
| 5 | `dsh-tools-not-installed` | **external-unavailable** |
| 6 | `rollback-inv2-frozen` | **keep-frozen** |

---

## 1. `judge-semantic-layer` — decision: **defer-with-trigger**

| 字段 | 内容 |
|---|---|
| **ID** | `judge-semantic-layer` |
| **decision** | defer-with-trigger（不建管线；等触发条件满足再进 P1 影子运行） |
| **理由** | L2 语义判据属**宣言级判据语义**（`src/services/judge/` 为人所有），其价值取决于「LLM 评审预算」与「最小评测集标注」两项外部投入；这两项均无预算与标注人天，贸然建管线会产出无法签字、无法复算的影子判据，反而制造「假绿/假红」噪声（提案 §6.2 已登记此类风险）。当前 P0 提案已把机制（L2 一票否决 + 冲突裁决 + 证据绑定）、最小评测集（12 样本 + 双阈值）、P0/P1/P2 路线与回滚写清（`JUDGE-L2-PROPOSAL-2026-12-05.md`，268 行），具备起步条件但缺**准入前提**。因此按「先决条件未满足 → 有明确触发再启动」处理，不空等用户、也不空转建管线。 |
| **触发条件**（满足任一组合即可启动 P1 影子运行） | ① **标注预算获批**：12 条最小评测集（提案 §4.1 S01–S12）获得 ≥1 名标注人 ≥2 人天预算，产出 `sampleSetVersion`；② **LLM 评审预算获批**：`llm.judge-v1` 影子评审的 token/费用上限获产品批准（影子只记录不签字，不改 `verdict`）；③ 二者齐备后，先做 P1 影子（只记录差异、不签字），P1 差异归因完毕且 §4.2 三阈值（一致率≥90% / 0 反向翻绿 / L1 自证不回归）全过，才进 P2 准入签字。 |
| **落地动作** | **不建管线、不改代码、不改 tasks.json / 判据 / ledger**。仅本决策定档 + backlog 回写终态；P0 提案文档保持原样作为「待触发」底座。 |
| **验证** | 无代码改动：`node scripts/check-file-size.mjs` → PASS（866/866，本轮实跑）；`node scripts/check-task-metadata.mjs` → PASS（题数 100，本轮实跑）；提案文档存在且 ≥120 行（268 行，已核）。 |
| **风险/残留** | 残留：L2 仍为 `available:false, required:false`，判据塔事实上只有 L0/L1；语义质量无法自动签字。触发前若有人把 L2 改成 `required:true`，会让未接 assessor 的进程一次性 `inconclusive`（`types.ts:151-153` 陷阱）——本决策明确禁止在 P1 之前改 `required`。 |

---

## 2. `no-pixel-baseline` — decision: **adopt-gated-pilot**

| 字段 | 内容 |
|---|---|
| **ID** | `no-pixel-baseline` |
| **decision** | adopt-gated-pilot（恢复单页面像素基线到 `client/e2e/`，用 `CODELENS_VISUAL_PIXEL` 门控，默认不启用） |
| **理由** | 试点已实证「1 页面 / 126,407 B / 同机二次 0 diff」可用（VISUAL-BASELINE 原读数 + 本轮复跑 1 passed），足以用极低成本锁住首页首屏不退化的**第一道像素哨兵**；但跨机渲染差异（字体/DPR/GPU）未解决，若默认启用会污染主 e2e 并产生跨机假红。故采用**门控试点**：能力落地（文件回归 `client/e2e/`、可一键启用），风险外包（默认 skip，不进 push/PR 主 CI）。这同时满足「UI 有像素回归能力」与「不引入长期不稳定门禁」两个目标。 |
| **落地动作** | ① `docs/agent/artifacts/pixel-pilot/visual.spec.ts` 与快照 `home-initial-win32.png`（126,407 B）本就与 `client/e2e/` 同名文件**字节一致**，已确认在 `client/e2e/` 就位；② 在 `client/e2e/visual.spec.ts` 用例首行加 `test.skip(!process.env.CODELENS_VISUAL_PIXEL, '视觉基线未启用：设 CODELENS_VISUAL_PIXEL=1 运行')`（attribution=human）；③ `VISUAL-BASELINE-2026-12-05.md` 更新为 adopt-gated 口径（启用/更新/平台差异/实跑）。**不改** `playwright.config.ts`、**不改** `scripts/e2e.sh`、**不接** push/PR 主 CI。 |
| **验证（实跑）** | 见 §2.1 实跑数字：不带 env → **1 skipped，exit 0**；`CODELENS_VISUAL_PIXEL=1` → **1 passed（2.0s），exit 0**；整目录 `npx playwright test`（无 env）→ **4 passed + 1 skipped（visual），exit 0**（主 e2e 默认不受影响）。 |
| **风险/残留** | 残留：① 本基线为 **win32** 产物，Linux/CI 需各自录制基线，不得复用；② 跨机稳定化（容器固定字体/DPR）未做；③ 若未来进 CI，须先补 Linux 基线并重走评审。**activation 残留**：要真正进门禁仍需人工确认（补 Linux 基线 + 去 skip 门控）。 |

### 2.1 像素基线实跑记录（本轮）

| 场景 | 命令要点 | 结果 |
|---|---|---|
| 不带 env（默认门控） | `npx playwright test e2e/visual.spec.ts`（无 `CODELENS_VISUAL_PIXEL`） | **1 skipped，exit 0** |
| 带 env 启用 | `CODELENS_VISUAL_PIXEL=1 npx playwright test e2e/visual.spec.ts` | **1 passed（2.0s），exit 0** |
| 主 e2e 默认 | `npx playwright test`（整个 `e2e/`，无 env） | **4 passed + 1 skipped，exit 0** |

> 环境：本机 Windows，`PLAYWRIGHT_CHROMIUM_EXECUTABLE` 自动探测 `ms-playwright/chromium-1255`；`webServer` 用 `node dist/app.js` @ 8124；`server/dist` + `server/dist-client` 已就位。

---

## 3. `ci-e2e-fence-gap` — decision: **adopt-local-draft**

| 字段 | 内容 |
|---|---|
| **ID** | `ci-e2e-fence-gap` |
| **decision** | adopt-local-draft（新增观测形 workflow 草稿并只本地落盘；不 push、不在 CI 实跑） |
| **理由** | CI 对 e2e / 变异探针确实无阻塞覆盖（主 `ci.yml` 只有 client+server 两 job；`e2e.yml` 仅 dispatch/schedule 旁路），缺口属实。但改 `.github/workflows/` 即改门禁，属需人批（用户授权不含 push）。折中方案是把缺口做成**观测形本地草稿**：`continue-on-error: true`、仅 `workflow_dispatch`，让缺口可评审、可 diff，却不改变任何实际门禁、不推送。这既落地「可自动产出草案」部分，又严守「不 push、不声称 CI 已跑」红线。 |
| **落地动作** | 新增 `.github/workflows/e2e-observability.yml`：独立 workflow（不并入 ci.yml）、两个 job（`e2e-observation` 跑 `bash scripts/e2e.sh`；`mutation-probe-observation` 跑 `node scripts/mutation-probe.mjs --dry --dirty` 观测形），均 `continue-on-error: true`、仅 `workflow_dispatch`。文件头明确标注「未推送、未在 CI 实际运行、启用需用户确认 push」。**不 git push / 不 commit**。 |
| **验证** | ① 文件存在：`exists=true`；② 文本检查：`name: e2e-observability`、`on:`、`workflow_dispatch`、两 job 名、`continue-on-error: true`×3、`bash scripts/e2e.sh`、`mutation-probe.mjs --dry --dirty` 全部命中，无制表符、缩进全为偶数、74 行（本轮实跑 node 检查）；③ **未在 CI 实跑，不声称 CI 已跑**。（本地 `--dry --dirty` 复跑得 exit 2，因本沙箱工作区为**脏**且非 CI checkout；干净 CI checkout 下脏闸不触发，仅做源串/判据在位校验——此点已在草稿注释写明，不作为「CI 结果」。） |
| **风险/残留** | **activation 残留**：真正生效需 ① 用户确认 push；② 人工评审触发条件；③ 按需去 `continue-on-error`；④ 与现有 `e2e.yml` 合并或替换避免重复。观测形 `--dirty` 在 CI 自动流中被脏闸强制 clean-only（`mutation-dirty-gate.mjs:27`），故该 job 只在**干净 checkout** 下有观测意义，脏 checkout 会 SKIP→exit 2（`continue-on-error` 兜底）。围栏 job 未纳入本草稿（`--allowed/--judge` 按题变化，易误配），维持 `docs/agent/ci-e2e-fence.draft.yml` 三 job 草案供参考。 |

---

## 4. `checkpoint-default-off` — decision: **keep-default-off**

| 字段 | 内容 |
|---|---|
| **ID** | `checkpoint-default-off` |
| **decision** | keep-default-off（维持 `CHECKPOINT_ENABLED` 默认关闭，不翻转默认值） |
| **理由** | 默认关闭是**产品宪法刻意设计**（`env.ts:112` `default('')` → `parseBool('')===false`；`.env.example` 不列该变量）。开启的真实代价是 **GB/月级写放大**（估算 50 文件 × 100 次/天 ≈ 146.5 GiB/月，`CHECKPOINT-DECISION-2026-12-05.md` §3），且存在「覆盖幻觉」——sys.exec/MCP 本不在快照白名单（`agent-loop.helpers.ts:50/69` 仅 `fs.write`），开启后易被误解为「全部可回滚」。在未消除覆盖幻觉、未定清理/留存策略前，翻转默认是**风险敞口大于收益**的决定，不应由 Agent 单方翻转。保留关闭，能力仍可经显式 `CHECKPOINT_ENABLED=true` 开启，用户按需启用即可。 |
| **落地动作** | **不改任何默认值/代码/配置**。仅本决策定档 + backlog 回写。现状证据以 `CHECKPOINT-DECISION-2026-12-05.md` 为准（`env.ts:112/316-318/410`、`agent-loop.service.ts:717/745`、`controllers` 409 闸）。 |
| **验证** | 无代码改动。复核默认未被翻转：`server/src/config/env.ts:112` 仍为 `default('')`；`node scripts/check-file-size.mjs` → PASS（866/866）；`node scripts/check-task-metadata.mjs` → PASS（100 题）。 |
| **风险/残留 / 回滚** | 维持关闭的风险：`fs.write` 覆盖/删除无「改了能退回」安全网，事故难复盘。**回滚**：本决策零变更，无需回滚。**未来若要开启**（enable-by-decision 路径）：需产品负责人批准 + 先补齐 §4 改动面（`agent-loop.helpers.ts`/`agent-loop.service.ts`/`sys-exec.tool.ts`/`mcp/`/`checkpoint.service.ts`）消除覆盖幻觉 + 定清理策略；回滚方式 = 把 `env.ts:112` 改回 `default('')` 并撤销开启示例，无数据迁移。 |

---

## 5. `dsh-tools-not-installed` — decision: **external-unavailable**

| 字段 | 内容 |
|---|---|
| **ID** | `dsh-tools-not-installed` |
| **decision** | external-unavailable（19 个 DSH 工具登记为「依赖外部宿主、当前不可调用」，不给任何可调用假象） |
| **理由** | 19 个 DSH 工具依赖 **DSH 宿主 tool service**（`defineTool` 运行时 + 插件装载 + 注册配置 + 宿主凭据），本仓库无 `skills/dsh/tools/` 目录、`manifest.json` 无 tools 字段、`BUILTIN_TOOLS`（28 个）不含任何 DSH 工具（`DSH-EXTERNAL-BLOCKERS-2026-12-05.md` §0/§3）。属宿主环境与外部配置问题，**非代码可解**；在没有可执行宿主时把它写成可调用能力，等于给 π 制造「调用幻觉」。故统一标 `unavailable-external`，并把解除路径登记清楚，待外部 preset 补全。 |
| **落地动作** | 不安装、不改注册、不写调用示例。分层登记（详见 `DSH-EXTERNAL-BLOCKERS-2026-12-05.md`）：**工具分组**＝16 工程工具 + 3 辅助工具（共 19，依据 `install-dsh-preset.mjs` 头注与 README「19 个 .mjs」）；**缺失宿主**＝DSH tool service（`defineTool` 运行时 + 插件装载）+ 宿主侧注册配置；**凭据/环境**＝宿主侧凭据/环境变量（逐条待外部 preset 补全，当前 19 条工具名全部 UNEXEC）；另 1 条技能 `hermes-translation-loss-reduction` 因名称 33 字符命中 `opaque_token` 正则未入库（47/48），二选一裁定（改名 ≤31 字符 / 白名单放宽密钥规则需 attribution=human）待人工。 |
| **验证** | 无代码改动。清单可逐条对回能力注册表（19 条全 UNEXEC，0 条可调用）；`skills/dsh/tools/` 目录缺失为实证；`check-file-size` / `check-task-metadata` 仍 PASS。**不伪造可调用**。 |
| **风险/残留** | 外部阻塞：需取原始 preset 包 `DSH-16工具-48技能_*.zip` 的 `tools/` 补全 19 个工具名与宿主配置/凭据，逐条冒烟后才可改标可用。技能命名裁定属判据/安全层，需人工。 |

---

## 6. `rollback-inv2-frozen` — decision: **keep-frozen**

| 字段 | 内容 |
|---|---|
| **ID** | `rollback-inv2-frozen` |
| **decision** | keep-frozen（维持 rollback / INV-2 冻结；不解封、不改代码） |
| **理由** | rollback 与 INV-2 属**安全红线冻结**（自动/多代回退会带来越权回退、二次破坏风险）；一致性阴影旁路与 diff 乙明确**不构成解封**。解封需要真实数据 + 人工批准 + 单代上限 + 审计留痕四类前置，缺一不可，属「不由 Agent 单方解封」的领域。故维持冻结，只把解封前置与禁止事项登记清楚，为未来人工解封留出可执行入口。 |
| **落地动作** | **不改冻结、不改任何代码/默认值**。解封前置登记见 `ROLLBACK-INV2-UNFREEZE-PRECONDITIONS-2026-12-05.md`：**真实数据**（≥30 次真实 run 回滚演练 / ≥5 工作区 / 覆盖 overwrite·create·rename·pruned·越权各 ≥3 例，脱敏）；**人工批准**（仓库 Owner + ≥1 code owner 双签，落 `agent-decisions/` ADR + ledger 可验证记录）；**单代上限**（只退 1 代、不链式跨代，沿用 ≤20 run 或 ≤200 MB 保留，pinned 除外）；**审计留痕**（operator/timestamp/checkpointId/runId/beforeSha256/afterSha256/reason/approveRef）。禁止：自动回退、多代回退、Agent 自批。 |
| **验证** | 无代码改动。`server/src/controllers/checkpoints.controller.ts` 零改动（哈希与冻结前一致，见 runlog C7：前缀 `b42ad9d668ad1b2c`）；`check-file-size` / `check-task-metadata` PASS；文档含「冻结/人工批准/单代/解封单」且不含「已解封」。 |
| **风险/残留** | 残留：rollback 仍不支持自动/多代回退，误覆盖事故只能靠单代快照回滚（且 checkpoint 默认关闭，见第 4 项）。解封需安全 + 产品联合批准并另开 ADR，本轮不自动化。 |

---

## 7. 边界与未做（逐条对账）

1. **不 push / 不 commit**：全部改动仅本地落盘。
2. **不全局安装 / 不持久改 PATH**：未执行任何安装或 PATH 变更。
3. **不改冻结安全红线**：checkpoint 默认值、rollback/INV-2 代码零改动。
4. **不改判据 / tasks.json / ledger / 其它 backlog 条目**：`server/self-upgrade/tasks.json`、`.self-upgrade/ledger.jsonl`、以及除本 6 项外的 backlog 条目均未动。
5. **不声称 CI 已跑**：CI 草稿仅本地落盘，未在 GitHub 运行。
6. 本批改动清单：本决策文档 + `server/self-upgrade/backlog.json`（6 项终态）+ `client/e2e/visual.spec.ts`（门控）+ `docs/agent/VISUAL-BASELINE-2026-12-05.md`（adopt-gated 口径）+ `.github/workflows/e2e-observability.yml`（本地草稿）。均 `attribution=human`。
