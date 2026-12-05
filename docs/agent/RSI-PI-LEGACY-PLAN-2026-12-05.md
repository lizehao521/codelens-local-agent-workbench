# RSI/π 遗留处置计划（2026-12-05）

> 依据：`docs/agent/RSI-PI-LEGACY-HANDOFF-2026-12-05.md` 第 1 节。
> 本轮只出计划，**不实现**下列 9 项。已解两项（`judge-mutation-probe`、`agent-loop-e2e-unexec`）已回写 backlog，不在本表。
> 分类口径：`auto-now` = 靶子可自动改且验证口径已存在（D4/scripts 类仍需 `attribution=human` 显式授权）；`needs-product-decision` = 改动会动判据/默认行为，需人裁决；`needs-external` = 依赖宿主/外部环境；`frozen` = 安全红线冻结。

| ID | 分类 | 最小下一步 | 验证口径 | 阻塞/需谁批 |
|---|---|---|---|---|
| `implement-first-green-fastpath` | auto-now | 在 `server/scripts/implement-task.ts` 落判据后加幂等快路径：先跑一次判据，全绿即写 `status=done` + implemented 账本 + `IMPLEMENTED=1` 并跳过派 agent；同时给 `auto-adopt.ts:483` 的 `status===0` 判据加白名单例外，不放宽橡皮图章主判。 | 单测覆盖两条分支（已绿跳过 / 未绿照常派单）；`implement-task` 对 `rsi-exec-tool-unapproval` 复跑应 `IMPLEMENTED=1` 且零 agent 轮；`auto-adopt` 自有判据保持全绿。 | 靶子在 `scripts/`（D4 人所有）：需人授权 + `.self-upgrade/baseline.json` 重锚；不接受 Agent 自批。 |
| `reissue-no-diagnosis` | auto-now | 在 `server/scripts/self-upgrade-loop.ts` 跨运行重派路径加一步：从上一轮 run 产物读机械诊断书，压成 ≤N 行的 `priorDiagnosis` 段落注入重派 prompt（无诊断则显式写 `no-prior-diagnosis`，不臆造）。 | 构造「首轮红 → 次轮重派」用例，断言 prompt 含上轮失败码/靶子/断言摘要；首轮新派 prompt 不得出现该段；budget 不超。 | 靶子在 `scripts/self-upgrade-loop.ts`（D4）：需人授权；注入长度上限由人定。 |
| `unexec-third-state` | needs-product-decision | 先出判据三态改造边界书：`scripts/check-self-upgrade.mjs` 的 Step 结果如何区分 `PASS/FAIL/UNEXEC`，以及历史 ledger、`rsi-tick` 读数、既有判据消费方（C1/套件地板）的兼容矩阵。方案未定前不动代码。 | 改名后 `agent.verify`（server 包）与 `npm run test:acceptance` 仍 exit 0；UNEXEC 用例能被新判据识别为第三态而非 FAIL；历史账本不重写。 | 改的是判据计算层（人所有）：需产品/判据维护人裁决三态语义与回退风险，批准后才实现。 |
| `judge-semantic-layer` | needs-product-decision | 先给 L2 语义判据架构提案：判据来源（LLM 评审 vs 人工标注）、与 L0/L1 的签字权限边界、冷启动样本、成本与可复现性；只写提案不建管线。 | 提案需给出「L2 不可被 L0 覆盖签字」的具体机制与一条可跑的最小评测集定义；无提案即不进入实现。 | 靶子在 `src/services/judge/`（受保护）+ 判据语义属宣言级：需产品/判据负责人批。 |
| `no-pixel-baseline` | needs-product-decision | 先给工具链方案：Playwright `toHaveScreenshot` 基线录制口径（视口/字体/CI 渲染差异）、基线存放位置与更新流程、容差阈值；本轮只出方案，不录全量基线。 | 试点 1 个稳定页面能产出基线并在二次运行 0 diff；变更容差与更新命令有明确 CLI；基线文件不入 `scripts/file-size` 口径。 | 引入新工具链 + 长期基线维护成本：需产品确认是否纳入门禁，再定是否接 CI。 |
| `ci-e2e-fence-gap` | needs-product-decision | 草案可自动产出：把 `bash scripts/e2e.sh`、`node scripts/mutation-probe.mjs`、围栏检查挂成独立 job（可先 `continue-on-error` 观测），只生成本地 diff，不推送。是否入门禁由人决定。 | 草案 workflow 通过 `actionlint` 或 YAML 解析；本地 `bash scripts/e2e.sh` 已 23/0 通过可作参照；配置未推送前不得写「CI 已跑」。 | 采纳即改门禁，需用户/门禁负责人批准；本轮明确不 push，靶子在 CI 配置层。 |
| `dsh-tools-not-installed` | needs-external | 先出外部阻塞清单：19 个依赖 DSH 宿主的工具逐条列「宿主/配置/凭据」需求，与 1 条因命名命中密钥规则未入库的技能分开登记；不给可调用假象。 | 清单可逐条对回能力注册表；未装项在能力视图标 `unavailable-external`；本轮不得把任何 DSH 工具写成可调用。 | 属宿主环境与外部配置，非代码可解；技能命名裁定需人工。 |
| `checkpoint-default-off` | needs-product-decision | 出产品决策请求：CHECKPOINT 默认关闭的当前收益/风险，开启后的快照体积与写放大估算、`sys.exec`/MCP 路径补快照的改动面；不改默认值。 | 决策文档需含「开启/维持关闭」两方案的验证与回滚路径；任一方案落地前默认值保持不变。 | 产品宪法明确默认关闭：仅产品负责人可改，Agent 不得翻转默认。 |
| `rollback-inv2-frozen` | frozen | 仅登记解封前置条件：真实数据样本要求、人工批准流程、单代回退上限与审计留痕；本轮不动冻结与代码。 | 解封前不得出现自动/多代回退路径；任何 rollback 相关改动应以「冻结解除单」为载体另行评审。 | 安全红线冻结：需安全/产品负责人联合批准，且不得自动化。 |

## 备注

- 顺序按交接单原序，未跳项；`judge-mutation-probe`、`agent-loop-e2e-unexec` 两项已完成回写，故不在本表。
- 任何 `auto-now` 项在 `scripts/` 下的落盘都必须带 `attribution=human` 并重锚 `.self-upgrade/baseline.json`，Agent 不自行改尺子。
- 本文件不改变 backlog 状态；未获批准的项保持 `open`。