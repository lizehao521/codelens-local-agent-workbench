# A-10a 轮裁决报告 · L2/L1 深层纯逻辑（Judge 判据 + Plan 准入 + RSI 门禁）

**日期**：2026-11-29
**触发**：L3 第二轮收官后，按架构层次转入 L2/L1 深层首轮未展开的纯逻辑模块
**范围**：A=judge 纯逻辑（criteria/probe-rubric/semantic/stats）；B=plan 准入 + RSI 门禁（plan-admission/task-decomposer/iteration-gate/rules-contract/change-domain/controlled-release）
**模式**：A/B 双开零工具派单；督导写真探针 6/6 + 追调用方裁决

---

## 总览

| 实例 | findings | 驳回 | 降级观察 | 够格真 bug |
|---|---|---|---|---|
| A（judge 逻辑） | 6 | 4（A-1/A-2/A-4/A-6） | 2（A-3/A-5） | **0** |
| B（plan/RSI 门禁） | 6 | 4（B-1/B-3/B-4/B-5） | 2（B-2/B-6） | **0** |

**结论：本轮零真 bug，零代码改动（空轮，无推送）。**

## 督导独立探针 —— 6/6 PASS

- rubric.items 恒为硬编码 5 项（A-1 除零不可达）✅
- 计划准入：无 activeItemId / id 不匹配拒绝、匹配放行、非写操作放行（B-1）✅ 4/4
- 域归类 resolveDomain 返回 D0-D4 枚举（B-2 "穿越"实为域分类，非文件访问）✅

## A 实例逐条裁决

| id | 严重度 | 主张 | 裁决 | 依据 |
|---|---|---|---|---|
| A-1 | P1 | rubric.items 空数组除零 | **驳回** | rubric 是硬编码 KERNEL_DECLARATION_RUBRIC（5 项）等固定表，items 恒非空；探针坐实。调用方不传空表 |
| A-2 | P1 | 消费 probe-rubric NaN score | **驳回** | coverage 来自 rubric.score（hits/length，分子分母均为整数）或 termCoverage；均为有限值，NaN 不可达 |
| A-3 | P2 | usage token 缺 finite 检查（A 自标 fp=True） | **观察** | A 自己 false_positive_likely=true；数据来自 provider usage，上游有校验 |
| A-4 | P2 | round3 不防 NaN/Infinity | **驳回** | 追调用方：stats.ts:166 明确"finite 才算分母，NaN/Infinity 不得污染均值"，调用前已过滤；round3 是纯格式化工具 |
| A-5 | P2 | NaN exit_code 被当非零（A 自标 fp=True） | **观察** | exit_code 来自子进程退出码（整数或 null），NaN 需人为构造；A 自标 fp |
| A-6 | P2 | goalTerms 非空但 coverage 为 NaN 作 score | **驳回** | coverage 由有限计算得出（A-2 已驳回 NaN 来源），三元分支不会产生 NaN |

## B 实例逐条裁决

| id | 严重度 | 主张 | 裁决 | 依据 |
|---|---|---|---|---|
| B-1 | P1 | AdmissionItem.status 未校验，已完成项可准入 | **驳回** | `activeItemId = selectActiveItem(items).id` 由 approved/running 条目派生（A-8 确认 create 初始 draft 不可经客户端变 active），非请求自报；evaluatePlanAdmission 只需比对 requestedId===activeId；探针 4/4 坐实 |
| B-2 | P1 | 路径归一化只处理 ../client/，其余可穿越 | **观察** | resolveDomain 是**变更域归类**（D0-D4），非文件访问/安全边界；残留 ../ 只导致归类到某域（探针：../../etc → D3，比 D1 更严），不会穿越工作区；files 来自 RSI 自身变更清单（governed） |
| B-3 | P1 | releaseCriteria catch 返回 {} 掩盖阈值变更 | **驳回** | catch 返回 {} = 判据回到默认阈值 = **fail-safe**（更严），不是 fail-open；差分丢失不会放宽判据。B 方向判断反了 |
| B-4 | P1 | verdict=improved 耗尽预算 escalate 可绕过 | **驳回** | verdict 来自内部 RsiVerdict 枚举（机械判决，非外部可控）；exhaustedButClean 还要求 priorFail=false/unexec=0/outOfScope=0/guardRegressed=0 五重全绿，是"第3/3次做对不回滚"的刻意设计（源码注释详述） |
| B-5 | P2 | tsconfig include 前缀匹配可 ../ 绕过 | **观察** | task-decomposer 路径来自 RSI 计划的受控输入，tsc 验收在沙箱内跑，非安全边界；前缀匹配属代码质量项 |
| B-6 | P2 | Git 回滚点静默降级快照模式 | **观察** | execFileSync 失败 catch → commit=null → 回滚走快照，是 **fail-safe 降级**（仍有回滚能力），非丢失回滚；属健壮性增强项 |

## 红线核对

tests/、账本、tasks.json、CI 尺子、判据内容：零改动；代码改动：**无（空轮）**；推送：**无**

## 验收

督导探针 6/6 PASS；全量沿用 A-7 基线（242 文件 / 2424 passed）；CI 判据 21 文件 / 100 passed

## 结论与下一步

L2/L1 深层纯逻辑第一批（judge + plan/RSI 门禁）审计完成，12 条 finding 零够格真 bug。
下一步 **A-10b**：eval 模块（propose/runner/suites/task-picker）。
