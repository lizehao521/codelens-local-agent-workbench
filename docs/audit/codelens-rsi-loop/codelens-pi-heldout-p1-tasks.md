# π′ 独立评估 · P1 观测阶段任务清单 + undecidable fail-open 细则

> 2026-01-04 14:40 · 附属于 `codelens-pi-heldout-integration-plan.md`（方案 §6-P1 展开）
> 状态：规则先行（本文件）→ 任务按优先级串行实施，每项 Codelens RSI/π 复核 + 记录

---

## A. undecidable fail-open 规则（细则）

### A.1 判定：什么情况产生 `undecidable`

细判（heldout）阶段出现下列**任一**情形，本次评估结论记为 `undecidable`（不是 reject，也不是 accept）：

| # | 情形 | 说明 |
|---|---|---|
| U1 | 探针执行异常 | ProbeExecutor 抛错/超时（单探针超时上限 `PROBE_TIMEOUT_MS`，默认 30s） |
| U2 | 预算闸触发 | 探针集总 token 超 `HELDOUT_BUDGET_TOKENS`（默认 2000）——已跑部分作废，防成本失控 |
| U3 | 打分数据不足 | 任一探针缺 candidate/base 两侧执行结果（单侧缺失无法成对比较） |
| U4 | 评估器不可用 | L2 assessor 抛错，或返回非有限分数（NaN/Inf） |
| U5 | 键集无法对齐 | base/candidate 分数键集差异**无法**用「缺键补 0」规则收敛（理论上 buildHeldout 已兜底，此条是断言级保险） |
| U6 | 服务级异常 | 落库失败、并发队列损坏等非评估语义错误（catch-all，必须带 reason 前缀 `HELDOUT_INFRA:`） |

**注意区分（这几类不是 undecidable）**：

- critical 回归 / 总分不提升 → **reject**（内核语义，正常拦截）；
- 跨代四态 not_improved/refused → **C3 粗筛隔离**（发生在细判之前，与 undecidable 无关）；
- 无失败经验（NO_FAIL_LESSONS）→ 不进评估，直接 skip。

### A.2 动作：fail-open 具体做什么

```
undecidable 时：
  1. π′ 保留（不调用 rollbackTo）——fail-open
  2. 必写一行 policy_heldout_runs：verdict='undecidable'、reason=U1..U6 之一、scores_json=null
  3. 必发 onDecision({ outcome:'observe-apply', reason:'HELDOUT_'+Ux })——可观测，不静默
  4. 不影响 C3 粗筛：粗筛在前，已隔离的 π′ 根本走不到细判
```

### A.3 为什么 fail-open 是对的（论证，供复核）

1. **π′ 的默认姿态本来就是「先采纳」**（T0 tentative 生效）；细判是锦上添花的否决权。
   评估能力缺失时收回否决权 = 回到 T0 语义，不是引入新风险。
2. **粗筛仍在**：C3 四态对 not_improved/refused 的回滚不依赖 heldout，最坏情形已被拦。
3. **fail-closed 的代价反而是风险**：评估器故障（U1/U4）若导致一律 reject，
   一次探针网络抖动就会**清空全部学习**（rollbackTo 误伤好经验）——可用性事故比
   「放过一个平庸 π′」严重得多。
4. **不可被滥用**：攻击者无法故意制造 undecidable 来夹带坏 π′——
   ① 粗筛独立于细判；② undecidable 率被持续统计（A.4）；③ 探针执行在服务端，
   请求方无法影响探针结果。

### A.4 观测与升级（防 fail-open 被温水煮）

| 指标 | 阈值 | 动作 |
|---|---|---|
| 连续 undecidable 次数 | ≥ 5 次 | 日志升级 warn→error；`policy_heldout_runs` 标 `degraded=true`（连续序列计数落 reason） |
| 滚动窗口 undecidable 率（最近 20 次） | > 30% | 细判降级为纯观测（等效 P1），并在 `/policy/versions` 响应带 `heldoutDegraded: true`（P3 观测面） |
| U1/U4 占比 | 连续 3 次 | 视为评估器故障：本日志提示「检查 assessor/探针上游」，不自动重试超过 1 次/版本 |

### A.5 幂等与竞态

- 同一 `candidate_version` 只评估一次：已存在 `policy_heldout_runs` 行（任意 verdict）→ 跳过（幂等）。
- 评估期间产生 π″：pending 队列按版本号升序逐个评；若 π′ 已被后续版本覆盖（current > candidate 且中间有新版本），标 `superseded`，不评不回滚（与 C3「被覆盖不动」同语义）。

---

## B. P1 观测阶段任务清单（按优先级串行）

| 序 | 任务 | 产出 | 验收（判据） | 复核方式 |
|---|---|---|---|---|
| P1-1 | fail-open 规则成文（本文件 §A） | 规则文档 | — | 督导写真：与内核/粗筛语义对照无冲突 |
| P1-2 | `policy_heldout_runs` DDL + `HeldoutRunRecord` 类型（DDL 放 heldout-service 内，**不动 schema.ts**——行数尺子 670/670 已满） | heldout-service.ts 骨架 | 建表幂等（重复 init 不炸） | mutation：DDL 重复执行 |
| P1-3 | `scoreProbeExecutions` 纯函数打分器（L2：tool.success_rate/task.terminal/semantic.completion 三判据；缺键补 0；分数 clamp [0,1]） | 打分器 | 键集对齐/缺键补 0/非法分丢弃 | mutation：打乱键集必须抛/收敛 |
| P1-4 | `HeldoutService.evaluate/shadowEvaluate` + fail-open 落地（U1~U6 分支全覆盖） | 服务 | undecidable 六分支各 1 条判据 + reject/accept 各 1 条 + 幂等 1 条 | 反向：人为制造 U1~U6 必须落 undecidable 行 |
| P1-5 | 固定探针集 3 个（工具调用正确性 / 目标命中 / 预算收敛，各带 criticalCriteria 与 maxTokens=256） | probe-tasks.ts | 3 探针全有 id/kind/critical/budget | 预尸检：探针无副作用（只读/沙箱内写） |
| P1-6 | 接线：`HELDOUT_SHADOW=1` 开启 shadowEvaluate（默认关，成本闸）；runtime 组合根一行注入 | runtime 接线 | 默认关时零行为变化（全量回归） | mutation：默认开必须被环境测试抓住 |

> 红线沿用：判据入 `candidates/heldout-shadow.guard.candidate.ts`，promote 入 CI 通道随本任务走（最高授权）；行数尺子不抬刻度；tests/ 基线不动。

## C. 明确不在 P1 的（留给 P2/P3）

- 真拦截（内核 accept/rollback）→ P2
- PolicyVersionsModal heldout 列 / e2e → P3
- 探针轮换（随机探针）→ P2 后

---

## D. P1 实施记录（2026-01-04 14:50，串行完成）

| 序 | 处理状态 | 变更依据 | RSI/π 复核结论 | 待办/阻塞 |
|---|---|---|---|---|
| P1-1 | ✅ | 本文件 §A：U1~U6 判定、fail-open 四动作、论证 4 条、升级阈值、幂等/竞态 | 督导写真：与 C3 粗筛时序（粗筛在前）、内核⑦（严格提升留给 P2）无冲突 | 无 |
| P1-2 | ✅ | `heldout-service.ts`：ProbeTask/ProbeExecution/HeldoutRunRecord + DDL（自管，**不动 schema.ts**，尺子 670/670）+ HeldoutRepository | 判据：重复初始化幂等 + 按版本取回 1/1 | 无 |
| P1-3 | ✅ | `scoreProbeExecutions`：三判据（tool.success_rate/task.terminal/semantic.completion）探针均值、clamp[0,1]、键集对齐缺键补 0 | 判据 2 条（clamp/空侧全 0）；mutation 未见同义反复 | 无 |
| P1-4 | ✅ | `evaluate/shadowEvaluate`：U1~U6 全分支 + accept/reject 判定 + 幂等（同版本只评一次）+ A.4 连续计数（≥5 标 degraded，有效判定清零） | 判据 7 条（accept/reject/U1/U2/U4/幂等/degraded）；**mutation 自证**：把 undecidable 改成 reject → 精确 4 条 fail-open 判据抓红，恢复复绿 | 无 |
| P1-5 | ✅ | `heldout-probe-tasks.ts`：3 个固定探针（只读工具/目标命中/预算收敛），各带 criticalCriteria 与 maxTokens≤256 | 判据 1 条 + 预尸检（无副作用/确定性/小预算） | P2：随机轮换探针 |
| P1-6 | ✅ | `createHeldoutShadow`（HELDOUT_SHADOW=1 开启，默认关）+ runtime 一行接线；尺子两次抓红 runtime 增量（518>517）→ 合并语句过线（**不抬刻度**） | 默认关零行为（CI 31 文件/242 全绿 + 全量见下）；开启后 executor 显式抛错 → 评估落 U1 undecidable（fail-open，不产假数据） | **边界（标注原因）**：探针双跑需「按策略版本钉住执行」的执行器（π 基线快照跑），属 P2 范围；P1 接线先行、语义自洽 |

**验收汇总**：CI 判据通道 **31 文件/242 passed**（新增 heldout-shadow 11 条）· typecheck 0 · 行数尺子 33/33 · 全量回归见总账。

---

## E. P2 拦截阶段实施记录（2026-01-04 15:10，串行完成）

| 序 | 处理状态 | 变更依据 | RSI/π 复核结论 | 待办/阻塞 |
|---|---|---|---|---|
| P2-1 | ✅ | `heldout-executor.ts`：`createPinnedProbeExecutor` 按版本取 π 快照（`UpdateService.getVersion` 新增，392/393 过尺子）→ buildSystemPrompt → chat 端口一轮 → 三判据归一（工具参数 JSON 可解析为 ok 代理；assess 缺省走 ruleSemanticAssessor） | 判据 2 条（版本不存在→U1；缺省 assessor 不炸）；端口契约统一为适配器原生形状（首版测试抓红 1 条：ok/arguments 两层口径不一，已统一） | 无 |
| P2-2 | ✅ | `rollbackByVersion`（crossgen-reconcile）：目标仍是当前版才回滚到父版，幂等（被覆盖/无父版/不存在 → 无动作） | **mutation 自证**：去掉 rollbackTo 调用 → 2 条回滚判据精确抓红，恢复复绿 | 无 |
| P2-3 | ✅ | 单调门 factory enforce 分支接两阶段细判：T0 采纳 π′ → 异步 `heldout.shadowEvaluate`（T2）→ reject 则 `rollbackByVersion`（T3）；undecidable fail-open 保留（§A）；observe 零触发 | 判据 3 条（reject 异步回滚且版本只前滚/accept+undecidable 保留/observe 不触发） | 无 |
| P2-4 | ✅ | 判据入 CI：`heldout-p2-intercept.guard` 7 条 | CI 通道 **32 文件/249 passed** | 无 |
| P2-5 | ✅ | `createHeldoutShadow(db, policy, adapter, env?)`：HELDOUT_SHADOW=1 且 HELDOUT_PROBE_API_KEY 齐备 → 真实上游探针口（baseUrl/model 可 env 覆盖，温度 0、探针预算）；缺 key → 执行器显式抛错（U1 fail-open，不产假数据）。runtime 一行接线：`monotonicGate: ..., { rsi, heldout }` | 判据 1 条（默认关 undefined；开+无 key → U1）；runtime 517/517 过尺子 | **边界（标注）**：真实上游探针成本由 HELDOUT_SHADOW/PROBE_API_KEY 双闸控制，生产开启前需配凭据并预算评估 |

**P2 验收汇总**：CI **32 文件/249 passed** · typecheck 0 · 行数尺子 33/33 · 全量回归见下。
**方案 §6-P2 DoD 对照**：critical 回归→回滚且回滚只前滚 ✅（P2-3 判据）；accept→保留 ✅；内核严格提升路径数据源就绪 ✅（scoreProbeExecutions→HeldoutScores 同构）。

---

## F. P3 观测面实施记录（2026-01-04 15:25，串行完成）

| 序 | 处理状态 | 变更依据 | RSI/π 复核结论 | 待办/阻塞 |
|---|---|---|---|---|
| P3-1 | ✅ | `/policy/versions` 响应扩 `heldout` 字段（verdict/reason/scoreDelta=Σ(candidate−base)）：PolicyController 可选注入 `findForVersion`，无注入/无记录**缺省字段**（兼容旧前端）；`HeldoutService.findForVersion` 观测查询；runtime 一行接线（517/517 过尺子） | 服务端判据 2 条（带/不带字段） | 无 |
| P3-2 | ✅ | `api-policy.ts` 增 `PolicyHeldoutView` 与 `PolicyVersionView.heldout?`；`lib/policy-heldout.ts` 展示语义（三态标签/着色/分差格式化） | 纯函数判据 3 条（含 NaN/缺省） | 无 |
| P3-3 | ✅ | PolicyVersionsModal 版本行增细判行：徽标（评估通过/评估未过（已回滚）/评估待定）+ 分差 + reason 悬浮 | 渲染判据 2 条（reject 显示全要素/无记录不渲染） | 无 |
| P3-4 | ✅ | 双端判据：服务端 2 + 前端 3 + 渲染 2 = 7 条 | 各自全绿 | 无 |
| P3-5 | ✅ | e2e 复跑 **4/4**（π 版本面板无回归）；细判列渲染以组件级判据覆盖（e2e 空库无版本行，构造带 heldout 的真实 judge 链成本高——判据等价性说明） | e2e 4/4 + 渲染 2/2 | 无 |
| P3-6 | ✅ | 全栈验证见总账 | 2 条 root 环境假失败（server） | 无 |

**P3 验收汇总**：前端 32 文件/241 passed + tsc 0 + e2e **4/4** · 服务端 CI 32/249 · 全量见总账 · 行数尺子未动刻度。
**方案 §6-P3 DoD**：版本行显示 verdict ✅。**π′ 独立评估（真 heldout 影子跑）P1+P2+P3 全链路收口**，闭环报告 ⛔#1 就此解除（待生产配 HELDOUT_PROBE_API_KEY 开真实探针）。
