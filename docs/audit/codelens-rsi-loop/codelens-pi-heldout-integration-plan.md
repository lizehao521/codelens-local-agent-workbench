# π′ 独立评估（真 heldout 影子跑）接入方案

> 2026-01-04 · 分支 `wokebuddy` · 状态：**设计定稿（待实施）**
> 解除目标：闭环报告 ⛔#1「π′ 独立评估——L2 语义评估未接入对账信号」
> 现有基础：B1 投毒隔离（历史基线）、C3 跨代两阶段对账（RSI 四态）、单调门内核 `acceptCandidate` 严格提升路径（**在等本方案的数据源**）

---

## 1. 问题定义

单调门内核（`server/src/services/governance/monotonic-accept.ts`）的采纳条件⑦是：

> 加权总分**严格提升**（candidate > base + ε）

它要求 `HeldoutScores { base, candidate }` 是「同一套留出用例分别跑 π 与 π′」的逐判据分数。而现状只有两种替代品：

| 现有信号 | 语义 | 为什么不够 |
|---|---|---|
| 本次 run 的 verdicts（B1 前） | run 质量 | 失败 run 读数天然低，严格提升会反向拒绝一切「从失败提炼经验」（D-56） |
| RSI 跨代四态（C3 在用） | L1 机械桥 | 只有 improved/not_improved/… 粗粒度结论，不是逐判据分数，喂不进内核 |

**缺口**：没有「π′ 效果」的独立测量。π′ 的效果只能在**后续任务**里显现——这是延迟反馈，必须靠评估设计补上。

## 2. 目标语义

```
heldout = 同一批固定探针任务上：π 的分数(base) vs π′ 的分数(candidate)
采纳条件 = 内核 acceptCandidate（critical 不回归 ∧ 总分严格提升）
```

与 C3 的关系（分层，不替换）：

```
T0  applyFromJudge 产 π′（tentative，立即生效）        ── 已有
T1  跨代四态对账（not_improved/refused → 回滚）        ── C3 已有（快速粗筛）
T2  影子评估（探针集跑 π′ vs 基线快照）→ HeldoutScores  ── 本方案新增（精细判决）
T3  acceptCandidate：accept → 确认；reject → rollbackTo  ── 内核已有，补数据源即激活
```

## 3. 数据源设计（三层，逐层升级）

| 层 | 信号 | 成本 | 作用 |
|---|---|---|---|
| L1 | RSI 跨代四态（现有 `RsiBridgeService.verdictForRun`） | 0（旁路已有） | 快速回滚（C3） |
| L2 | `ruleSemanticAssessor`（`judge/semantic.ts` rules.v1）对探针的 (goal, finalAnswer) 打分 | 低（纯函数） | 逐判据分数的「廉价版」 |
| L3 | **影子跑**：固定探针任务分别以 π 基线快照 / π′ 各执行一次（温度 0、小预算、假上游或真上游） | 中（每次 π′ 触发 2×N 次小 run） | **真 heldout**（金标准） |

**渐进策略**：Phase 1 先用 L2 分数顶上（同一 assess 逻辑对两次执行产物打分），Phase 3 升级 L3 影子跑；`HeldoutScores` 结构不变，只换生产者。

## 4. 组件与接口草案（贴合现有符号）

### 4.1 新增 `server/src/services/governance/heldout-service.ts`

```ts
/** 固定探针任务：确定性、小预算、无副作用（只读/沙箱内写）。 */
export interface ProbeTask {
  id: string;
  taskKind: TaskKind;
  message: string;
  criticalCriteria: string[];   // 该探针守护的关键判据
  maxTokens: number;            // 单探针预算上限（防成本失控）
}

export interface HeldoutRunRecord {
  candidateVersion: number;     // 被评估的 π′ 版本号
  baseVersion: number;          // 基线 π 版本号（快照）
  scores: HeldoutScores;        // 与内核同构：{ base: Record<criterion, number>, candidate: ... }
  verdict: 'accept' | 'reject' | 'undecidable';
  reason: string;
  createdAt: number;
}

export class HeldoutService {
  /** 对 (π 基线快照, π′) 各跑一遍探针集，L2/L3 打分后产出 HeldoutScores。 */
  evaluate(baseline: PolicySnapshot, candidate: PolicySnapshot, runId: number): Promise<HeldoutRunRecord>;
  /** 只观测不拦截（Phase 1 模式）。 */
  shadowEvaluate(...): Promise<void>;
}
```

### 4.2 打分器（L2 起步）

```ts
export function scoreProbeExecutions(
  tasks: ProbeTask[],
  baselineExec: ProbeExecution[],   // π 跑出来的轨迹（goal/finalAnswer/工具成功）
  candidateExec: ProbeExecution[],
  assessor: SemanticAssessor = ruleSemanticAssessor,
): HeldoutScores
```

- 逐判据分数合成：`tool.success_rate`（探针内工具成败）、`task.terminal`（是否收敛）、L2 `semantic.completion`（assessor 的 score）等；键集对齐（内核⑤要求）。
- critical 集合 = 各探针 `criticalCriteria` 的并集。

### 4.3 接进单调门（替换 C3 的粗筛位，或与其串联）

`createMonotonicApplyHookFromJudgeRepo`（`monotonic-gate.ts`）的 enforce 分支演进为：

```
enforce:
  1. C3 粗筛（现有）：跨代 not_improved/refused → 立即隔离          ← 保留，零成本
  2. heldout 细判（新增）：HeldoutService.evaluate(...)
       → applyMonotonicGate(next, { heldout, criticalCriteria })   ← 内核 acceptCandidate
       → accept: 落 π′ ；reject: rollbackTo(parentVersion)
```

无探针数据（冷启动/评估失败）→ `undecidable` → **保留 π′ + 标记**（fail-open with observability；理由见 §7 风险 3）。

### 4.4 落库

```sql
CREATE TABLE policy_heldout_runs (
  id INTEGER PRIMARY KEY,
  judge_run_id INTEGER NOT NULL,       -- 溯源：哪次判决产的 π′
  candidate_version INTEGER NOT NULL,
  base_version INTEGER NOT NULL,
  scores_json TEXT NOT NULL,           -- HeldoutScores 序列化
  verdict TEXT NOT NULL,               -- accept | reject | undecidable
  reason TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_heldout_candidate ON policy_heldout_runs(candidate_version);
```

前端：`PolicyVersionsModal` 已有「回滚」徽标（E3）→ 增加 heldout 列（verdict + 总分 delta），复用 `/policy/versions` 扩展字段。

## 5. 触发与时序（复用「测量轮」概念）

agent-loop 已区分 `rsiMeasure`（测量轮）与干活轮（`nonMeasureSessions`）。影子评估挂同一节奏：

```
π′ 产生（judge:update）
  ├─ 计入队列 policy_heldout_runs(pending)
  └─ 下一个测量窗口（或显式 API 触发）执行 HeldoutService.evaluate
       ├─ 跑探针集 ×2（π 快照 / π′）—— 并行但隔离（独立 session、假上游可测）
       ├─ 打分 → 写 policy_heldout_runs
       └─ reject → rollbackTo（只前滚，可审计）
```

- **防抖**：同一 π′ 版本只评估一次；评估期间又产生 π″ → 排队逐个评估（版本号单调，队列天然有序）。
- **预算闸**：探针集单轮总 token 上限（复用 budget-authority 思路），超限 → `undecidable`。

## 6. 分阶段落地（每阶段独立可验收）

| 阶段 | 内容 | 验收（红基线→绿） | 工作量 |
|---|---|---|---|
| **P1 观测** | `HeldoutService` + 探针集 3 个（工具调用/目标命中/预算）+ `policy_heldout_runs` 落库 + shadowEvaluate（只记录） | 判据：探针分回归时 shadowEvaluate 产出 reject 记录（不拦截） | 1~2 天 |
| **P2 拦截** | enforce 分支接 `applyMonotonicGate` 内核路径；`reconcileCrossGenerationRollback` 升级为 `reconcileHeldoutRollback`（heldout reject → rollbackTo） | 判据：critical 回归 → π′ 被回滚且版本号只前滚；accept → 保留 | 1 天 |
| **P3 观测面** | PolicyVersionsModal heldout 列 + `/policy/versions` 扩展 + e2e | e2e：版本行显示 verdict | 0.5 天 |

## 7. 风险与裁决

| 风险 | 裁决 |
|---|---|
| 1. 探针集过拟合（π′ 只对探针好） | 探针轮换：固定核心 3 个 + 每轮从任务语料抽 2 个随机探针（种子可复现） |
| 2. L2 规则评估器不稳（rubric 未命中时退化为词项覆盖） | P1 先 shadow 积累对照数据；assessor 分数与 L1 四态分歧率 > 30% 时 P2 缓启动（仅告警不拦截） |
| 3. 冷启动 fail-open 会不会放坏经验？ | 与 C3 粗筛串联：四态已拦掉 not_improved/refused；heldout 只对「四态放行」的 π′ 细判。双层后 fail-open 面很小 |
| 4. 成本（每次 π′ 2×N 小 run） | 探针 maxTokens=256、N=3~5；仅 π′ 产生才触发；假上游下 CI 免费 |
| 5. 评估延迟期间 π″ 产生 | 队列逐版本评估；被后续版本覆盖的 pending 直接标 superseded（不浪费跑） |

## 8. 判据计划（candidates/heldout-shadow.guard.candidate.ts）

1. 红基线：探针分 critical 回归 → 内核 `CRITICAL_REGRESSION` 拒绝（现有内核用例覆盖，补集成断言）
2. `scoreProbeExecutions` 键集对齐、缺键补 0（内核⑤要求）
3. undecidable 降级：评估异常/超预算 → 保留 π′ + verdict='undecidable'
4. 幂等：同版本重复评估不重复回滚（对齐 C3「被覆盖不动」）
5. mutation：打分器故意把 candidate 分调低 → P2 拦截路径必须抓红

## 9. 与现有代码的挂接点一览

| 现有符号 | 位置 | 挂接动作 |
|---|---|---|
| `acceptCandidate` / `buildHeldout` | governance/monotonic-accept.ts | **不动**（等数据源，P2 直接喂） |
| `createMonotonicApplyHookFromJudgeRepo` | governance/monotonic-gate.ts | enforce 分支 +1 步 heldout 细判 |
| `reconcileCrossGenerationRollback` | governance/crossgen-reconcile.ts | 升级版并存：粗筛（四态）→ 细判（heldout） |
| `RsiBridgeService.verdictForRun` | rsi/rsi-bridge.service.ts | 保持（L1 粗筛） |
| `ruleSemanticAssessor` | judge/semantic.ts | 复用为 L2 打分器 |
| `rsiMeasure` 测量轮 | agent-loop.service.ts | 影子评估挂同一窗口 |
| `PolicyVersionsModal` | client/.../PolicyVersionsModal.tsx | P3 加 heldout 列 |

## 10. 验收定义（DoD）

- [ ] P1 shadow 数据落库，连续 10 次 π′ 有 heldout 记录且与 L1 四态分歧可解释
- [ ] P2 拦截判据全绿 + 全量回归零回归 + 行数尺子不抬刻度
- [ ] 决策日志 D-59 记录「undecidable fail-open」裁决与分歧率数据
- [ ] 闭环报告 ⛔#1 → ✅
