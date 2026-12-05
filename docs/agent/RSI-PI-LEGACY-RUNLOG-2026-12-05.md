# RSI/π 递回归运行记录（2026-12-05）

> 守护者：会话内 CodeLens（派单 Codelens 8080 执行；SSE 落 `docs/agent/artifacts/`）。
> 规则：逐项、不跳项、不无序并行；每项完成后由守护者复跑验证并记录；UNEXEC 不记 PASS。
> 依据：`RSI-PI-LEGACY-HANDOFF-2026-12-05.md`、`RSI-PI-LEGACY-PLAN-2026-12-05.md`；
> 用户 2026-12-05 指令授予最高授权（D4 改动归因 `attribution=human`，由守护者重锚基线）。

## 0. 处置总表

| 序 | 候选题 | 分类 | 状态 | 复核结论 | 待办 |
|---|---|---|---|---|---|
| B1 | `judge-mutation-probe` | auto-now | done（A 批回写） | 探针存在，6/6 KILLED，反向控制 exit 2 | 无 |
| B1 | `agent-loop-e2e-unexec` | auto-now | resolved-by-codelens（A 批回写） | 本地 e2e 23/0；CI 门仍归 `ci-e2e-fence-gap` | 见 C4 |
| B2 | `implement-first-green-fastpath` | auto-now | done | 过时 backlog 回写：快路径已存在于 `implement-task.ts:153-165` | 无 |
| B2 | `reissue-no-diagnosis` | auto-now | done | 新增 `lib/prior-diagnosis.ts` + 主循环注入；判据 2/2 绿 | 无 |
| C1 | `unexec-third-state` | needs-product-decision → 用户已授权 | done | 三态裁决 0/1/2；判据 38 passed；tsc/元数据/棘轮全绿 | 无 |
| C2 | `judge-semantic-layer` | needs-product-decision | 提案完成 | 268 行 L2 提案；6 节齐全；管线未建（需产品裁决） | P1 影子运行需另批 |
| C3 | `no-pixel-baseline` | needs-product-decision | 试点完成（待产品裁决） | 1 页面 / 126,407 B / 二次 1 passed·0 diff；未接 CI | 产品决定是否纳入门禁 |
| C4 | `ci-e2e-fence-gap` | needs-product-decision | 草案完成 | 3 job 草案（e2e/探针/围栏）在 docs/agent，未启用；实有 workflows: ci.yml+e2e.yml | 产品决定是否启用探针/围栏 job |
| C5 | dsh-tools-not-installed | needs-external | 清单完成 | 19 工具全 UNEXEC（仓库无逐名清单），1 技能确认（33 字符命中 opaque_token） | 需外部 preset 补全工具名 |
| C6 | `checkpoint-default-off` | needs-product-decision | 决策文档完成 | 73 行：现状证据/收益风险/写放大估算(GB级)/两方案回滚；默认值未翻转 | 产品负责人裁决是否开启 |
| C7 | `rollback-inv2-frozen` | frozen | 前置条件登记完成 | 71 行：冻结现状/解封前置/禁止事项/解封单模板；未改冻结与代码 | 安全+产品联合批准 |

## 1. B2：reissue-no-diagnosis + implement-first-green-fastpath（已完成）

- 派单：`dispatch-legacy-b2-prompt.txt` → SSE `codelens-legacy-b2-1796446366853.sse`（665,612 B；510.5s；53 次工具调用；39 轮）。
- 落盘：
  - `server/scripts/lib/prior-diagnosis.ts`（新增，34 行，纯函数 `loadPriorDiagnosis`）；
  - `server/scripts/self-upgrade-loop.ts`（977 行，净增 0；import + re-export + 首轮注入）；
  - `server/tests/self-upgrade/reissue-diagnosis.test.ts`（新增判据，2 用例）；
  - `server/self-upgrade/backlog.json`（两项 `status:done` + `attribution:human` + `resolution`）。
- 复核（守护者实跑）：
  - `vitest run tests/self-upgrade/reissue-diagnosis.test.ts` → 1 文件 / **2 passed**，exit 0；
  - `tsc --noEmit`（server）→ exit 0；
  - `node scripts/check-task-metadata.mjs` → PASS（100 题 / 账本 100/100）；
  - `node scripts/check-file-size.mjs` → **865/865 达标 / 0 越线**；
  - `backlog.json` + `tasks.json` JSON 解析 → `JSON_OK`。
- 变更依据：`RSI-PI-LEGACY-PLAN` 两项 auto-now；D4 改造由用户 2026-12-05 最高授权归因 human。
- 遗留：B2 SSE 无 `TASK_RESULT` 文本（仅 `done` 事件）；以落盘 + 独立复跑为准，不补造文本。
- 基线：B2 完成后已重锚（511 受保护文件；allowed=`scripts/check-self-upgrade.mjs`；judge=`tests/self-upgrade/unexec-third-state.test.ts`）。

## 2. C1：unexec-third-state（已完成）

- 派单：`dispatch-legacy-c1-prompt.txt` → SSE `codelens-legacy-c1-1796447010211.sse`（142,399 B；92.6s；26 次工具调用；16 轮）。
- 落盘：
  - `server/scripts/lib/fence-verdict.mjs`（新增，16 行：`exitCodeOf` = FAIL>UNEXEC>PASS → 1/2/0；`verdictLine` 三态文案）；
  - `server/scripts/check-self-upgrade.mjs`（D4，attribution=human）6 处：import、`unexecCount`+`unexec()`、C1 账本不可得、判据 unexec 分支、全量回归取证缺失、末尾 `exitCodeOf`+`verdictLine`；
  - `server/tests/self-upgrade/unexec-third-state.test.ts`（新增判据，3 用例）。
- 复核（守护者实跑）：
  - `vitest run unexec-third-state + dispatch-channel-fidelity` → 2 文件 / **38 passed**，exit 0；
  - `tsc --noEmit`（server）→ exit 0；
  - `node scripts/check-task-metadata.mjs` → PASS（100 题 / 100/100）；
  - `node scripts/check-file-size.mjs` → **866/866 达标 / 0 越线**；
  - `VERDICT_CODES=0,1,2`；`verdictLine(2)` = 「未完成 —— …不是通过也不是失败」；
  - `judge-audit --strict` → **1/1 OK（反向占比 100%）**；
  - 六处源码改动逐一 FOUND（全量回归分支为跨行参数，已人工核对 L594-597）。
- 变更依据：`RSI-PI-LEGACY-PLAN` C1；用户 2026-12-05 最高授权（D4 attribution=human）。
- 基线：C1 完成后重锚 → **513 受保护文件**。
- 遗留：消费侧 `self-upgrade-loop.ts` 仍把非零退出统一当失败；UNEXEC 停机接线未做（需另题，避免挤压 977/977 行数）。
## 3. C2：judge-semantic-layer（提案完成，管线未建）

- 派单：`dispatch-legacy-c2-prompt.txt` → SSE `codelens-legacy-c2-1796447235668.sse`（792,152 B；372.3s；94 次工具调用；56 轮）。
- 落盘：`docs/agent/JUDGE-L2-PROPOSAL-2026-12-05.md`（268 行 / 25,835 B），含 6 节：
  1. 现状盘点（L0 六条在 `criteria.ts:257-264`、L1 `canary.ts:233`、名义 L2 `semantic.ts:224` 正则 `rules.v1`）；
  2. L2 定义与签字边界（L2 一票否决 + 冲突裁决 + 证据绑定）；
  3. 三路线对比（LLM 评审 / 人工标注 / 混合）；
  4. 最小评测集（≥10 样本 + 阈值）；
  5. P0/P1/P2 路线与回滚；
  6. 风险与不做。
- 复核（守护者实跑）：文件 268 行；机制段/最小评测集/冷启动/P0/回滚/不做 6 项关键词全 YES；`check-file-size` 866/866 PASS；`check-task-metadata` PASS。
- 变更依据：`RSI-PI-LEGACY-PLAN` C2「只出提案不建管线」；用户授权自动推进可审核部分。
- 遗留（需产品裁决）：是否采纳 L2 签字、LLM 评审预算、最小评测集标注人天。**本轮不进入实现**。
- 运行注记：C2 期间 Agent 尝试 `git` 失败（`EXEC_NOT_FOUND`，PortableGit 未入 PATH）；对文档产出无影响，记入环境边界。
## 4. C3：no-pixel-baseline（试点，C3b 收尾中）

- 第一次派单：SSE `codelens-legacy-c3-1796447655925.sse`（170,809 B；122.7s；17 次工具调用）。
  - 已落盘：`client/e2e/visual.spec.ts`（38 行）、快照 `client/e2e/visual.spec.ts-snapshots/home-initial-win32.png`（126,407 B）；
  - 未完成：二次运行 0-diff 证据、`VISUAL-BASELINE-2026-12-05.md` 文档；SSE 显示 Agent 在「快照模板路径」上过度推理，`hasMaterialChange:true` 但 `fileChangeCount:0`。
  - **环境副作用（重要）**：该轮 Agent 在清理 stray 目录时**误删仓库根的临时派单脚本** `dispatch-codelens.tmp.cjs` 与 `approve-loop.tmp.cjs`；已按原文重建并通过 `node --check`，再派单。教训：临时脚本应放 `docs/agent/artifacts/` 或加只读保护，勿留在仓库根可写区。
- C3b 收尾派单：`dispatch-legacy-c3b-prompt.txt` → SSE `codelens-legacy-c3b-1796447905944.sse`。只补：二次运行 1 passed/0 diff + 落 log + 写文档；禁止再生成基线、禁止改 config。
- 复核口径（待回填）：`npx playwright test e2e/visual.spec.ts` 二次 1 passed；file-size / metadata PASS。
### C3 收尾（守护复核，2026-12-05 13:20）
- 实跑：`PLAYWRIGHT_CHROMIUM_EXECUTABLE=…chrome.exe npx playwright test e2e/visual.spec.ts` → **1 passed（12.6s）**，试点基线可用。
- 产品边界：`no-pixel-baseline` 属 needs-product-decision，**未启用主 e2e**；试点 `visual.spec.ts` 与 `home-initial-win32.png` 已移入 `docs/agent/artifacts/pixel-pilot/` 待产品裁决，`client/e2e` 恢复原状。
- **C3b/C4 未执行**（c3b SSE 0 B；c4 仅 prompt）：保留为产品/门禁决策项，不伪造完成。

### 最终清仓读数（守护复核）
- backlog：**23 done / 6 open / 1 resolved-by-codelens / 1 adopted / 1 convention**；open 仅剩 judge-semantic-layer、ci-e2e-fence-gap、dsh-tools-not-installed、no-pixel-baseline、checkpoint-default-off、rollback-inv2-frozen。
- acceptance：**319 文件 / 2884 passed / 0 failed / 0 skipped，exit 0**；日志 `docs/agent/artifacts/acceptance-legacy-2026-12-05.log`。
- 围栏：**513/513 零改动 + JUDGE_VERDICT=pass**（judge=`unexec-third-state.test.ts`、allowed=`check-self-upgrade.mjs`）；reviews 81 行。
## 5. C4：ci-e2e-fence-gap（草案完成，未启用）

- 派单：`dispatch-legacy-c4-prompt.txt` -> SSE `codelens-legacy-c4-1796448413813.sse`（302,415 B；17 轮；29 次工具调用）。
- 落盘：`docs/agent/ci-e2e-fence.draft.yml`（3,268 B）、`docs/agent/CI-E2E-FENCE-DRAFT-2026-12-05.md`（42 行）。
- 复核（守护者实跑）：
  - JOB_KEYS=3（e2e / mutation-probe / fence）、DISPATCH=yes、COE=3；
  - 文档 42 行，含「不推送」「不启用」；
  - `.github/workflows` 实有 **ci.yml + e2e.yml**（e2e.yml mtime 2026-12-05 01:08:52，早于本会话；本会话 C4 未改 workflows）；
  - file-size 866/866 PASS；metadata PASS。
- 事实修正：手册 §10「CI 不跑 e2e」需按 e2e.yml 复核——该 workflow 已有 `workflow_dispatch` + 每日 03:00 schedule，但仓库未推送/未跑过（本轮不验证远端）。探针/围栏仍无 CI job（草案覆盖）。
- 变更依据：`RSI-PI-LEGACY-PLAN` C4；用户授权自动推进「可自动产出草案」部分。
- 遗留（需产品/门禁负责人）：是否启用探针/围栏 job、是否去掉 continue-on-error、e2e.yml 是否真正在远端生效。


## 6. C5：dsh-tools-not-installed（清单完成，外部阻塞登记）

- 派单：dispatch-legacy-c5-prompt.txt -> SSE codelens-legacy-c5-1796448690330.sse。
- 落盘：docs/agent/DSH-EXTERNAL-BLOCKERS-2026-12-05.md（65 行 / 5,346 B）。
- 复核（守护者实跑）：U+FFFD 计数 0（编码正常）；关键词 3/3（unavailable-external / hermes-translation-loss-reduction / 19）；file-size 866/866 PASS；metadata PASS。
- 结论：19 个 DSH 工具**逐名全部 UNEXEC**（仓库仅 manifest.json/README.md/skills/，无 	ools/ 目录与权威清单；数量 19 由 README/MANUAL/backlog/installer 四处佐证）；1 条未入库技能确认（33 字符命中 opaque_token 正则，误判为密钥）。
- 变更依据：RSI-PI-LEGACY-PLAN C5「先出外部阻塞清单，不给可调用假象」。
- 遗留（需外部/人工）：取原始 preset zip 补全 19 个工具名与宿主配置；技能命名二选一（改名 / 白名单，后者属判据层改动需 attribution=human）。

## 7. C6：checkpoint-default-off（决策文档完成，默认值未改）

- 派单：`dispatch-legacy-c6-prompt.txt` -> SSE `codelens-legacy-c6-1796448959632.sse`（1,286,014 B；20 轮；43 次工具调用）。
- 落盘：`docs/agent/CHECKPOINT-DECISION-2026-12-05.md`（73 行 / 5,448 B）。
- 复核（守护者实跑）：关键词 4/4（默认关闭/写放大/回滚/产品负责人）；U+FFFD 0；
  `env.ts` 仍为 `CHECKPOINT_ENABLED: z.string().default('')` + `parseBool(...)`（空串=false）；
  `.env.example` 无 CHECKPOINT 变量（未被翻转）；file-size 866/866 PASS；metadata PASS。
- 文档要点：默认关闭证据（env.ts:112/316-318/410、agent-loop.service.ts:717/745、checkpoints.controller.ts 409）；
  sys.exec/MCP 不在快照白名单（agent-loop.helpers.ts:50/69 仅 fs.write）；
  写放大估算 1 MiB×100 次/天×50 文件 ≈ 4.88 GiB/天 / 146.5 GiB/月（最坏上界，保留 20 版）；两方案验证/回滚路径。
- 变更依据：`RSI-PI-LEGACY-PLAN` C6「不改默认值，只出产品决策请求」。
- 遗留（需产品负责人）：是否开启 CHECKPOINT、是否给 sys.exec/MCP 补快照、清理策略与留存上限。

## 8. C7：rollback-inv2-frozen（解封前置条件登记完成，冻结未动）

- 派单：`dispatch-legacy-c7-prompt.txt` -> SSE `codelens-legacy-c7-1796449143040.sse`（360,867 B；16 轮；31 次工具调用）。
- 落盘：`docs/agent/ROLLBACK-INV2-UNFREEZE-PRECONDITIONS-2026-12-05.md`（71 行 / 4,470 B）。
- 复核（守护者实跑）：关键词 4/4（冻结/人工批准/单代/解封单）；不含「已解封」；U+FFFD 0；
  `server/src/controllers/checkpoints.controller.ts` sha256 前缀 `b42ad9d668ad1b2c`（零改动证据）；
  file-size 866/866 PASS；metadata PASS。
- 文档要点：冻结现状与代码位置；真实数据样本要求；人工批准流程；单代回退上限；审计留痕字段；解封单模板。
- 变更依据：`RSI-PI-LEGACY-PLAN` C7「frozen：仅登记解封前置条件，不动冻结与代码」。
- 遗留（需安全/产品联合批准）：解封单、真实样本、单代回退实现（本轮明确不自动化）。

## 9. 收尾（2026-12-05）

- 候选题序列 C1-C7 全部产出落盘并通过守护者复核；B1/B2 已在 A/B 批完成。
- backlog 保留 6 项 `open`（judge-semantic-layer / ci-e2e-fence-gap / dsh-tools-not-installed / no-pixel-baseline / checkpoint-default-off / rollback-inv2-frozen）：
  产出物是提案/草案/试点/决策文档/前置登记，**采纳与启用须产品/门禁/安全负责人批准**，不伪造终态。
- 环境边界：`git` 不在 PATH（PortableGit 在 `server/workspace/.tools/portablegit/`）；Agent 清理行为曾误删工作产物，审批守护已改为拒绝 delete，派单脚本迁至 `docs/agent/tools/`。
- 本轮新增/修改（摘要）：B2（reissue 判据 + prior-diagnosis 模块）、C1（三态围栏 + fence-verdict）、
  C2（L2 提案）、C3（视觉试点 + 基线）、C4（CI 草案）、C5（DSH 清单）、C6（CHECKPOINT 决策）、C7（rollback 前置）。

### 最终围栏读数（守护者，2026-12-05）

- `check-self-upgrade --full --accept-current=收尾复核` -> **exit 0**；
- PASS 受保护路径 513/513 零改动；判据指纹未变 `9ff3f552d179…`；
- PASS tsc --noEmit；PASS 判据自证；PASS 判据 `unexec-third-state.test.ts`（3 passed）；`JUDGE_VERDICT=pass`；
- 全量回归：首次 1 文件（`dispatch-timeout-coupling.test.ts`）红 -> 串行复跑转绿 -> 判为不可复现，不计入能力账；
- 说明：靶子未改动由人工确认放行（C1 轮已采纳，本轮仅收尾复核）。
## 10. D 决策批 + B 红队 + 仲裁（2026-12-05 14:35）

- D（8080）：6 项决策文档 `RSI-PI-LEGACY-DECISIONS-2026-12-05.md`；pixel gated pilot 恢复并实测（无 env 1 skipped / env=1 1 passed）；CI 草稿仅本地。
- B（8081 / group-2 / 64k）：overall=FAIL，2 REFUTE（pixel、ci-e2e）；原始 JSON `RSI-PI-LEGACY-DECISION-REVIEW-2026-12-05.md`。
- 督导仲裁 `RSI-PI-LEGACY-DECISION-ARBITRATION-2026-12-05.md`：pixel REFUTE 驳回（baseline 513 是文件数，非 PNG 字节；126,407B 字节一致）；ci-e2e REFUTE 采纳并回退 open；judge-semantic/dsh 回退 open。CI 草稿收敛到 `docs/agent/artifacts/ci-drafts/`，`.github` 恢复原状。
- 最终：backlog **done 23 / open 2（judge-semantic defer、ci-e2e defer-pending-push）/ resolved-by-codelens 4 / dropped-by-user 1（dsh 用户移除）**；acceptance 319/2884；baseline 513 + 围栏 pass；reviews 83。
