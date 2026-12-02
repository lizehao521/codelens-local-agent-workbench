# D4 方案：Update 维题集补全 + 重派诊断回灌 + 账本 verified 补全

> 本文档是 Agent 产出的**方案**，不是实现。D4 目录（`tests/`、`krsi/`、`src/services/{judge,rsi,eval}/`、`scripts/`、`self-upgrade/`）人所有，Agent 改不得。方案由人审阅、promote、落地。
>
> 数据口径：2026-12-01 实测。

## 0. 现状实测

### 0.1 四维题集分布（`self-upgrade/tasks.json`）

| 维度 | 题数 | 占比 |
|------|------|------|
| Judge | 26 | 49.1% |
| Act | 21 | 39.6% |
| Memory | 5 | 9.4% |
| **Update** | **1** | **1.9%** |
| 合计 | 53 | 100% |

Update 维唯一 1 题 `agent-verify`（"「改完必须验」只有提示词，模型可以自述通过"），status=done，releasedIn=2.21.0。

**缺口**：Update 维题集为 0 题（唯一 1 题已 done）。四维 Act/Judge/Memory/Update 的闭环最后一环（r → Update → π'）在题集层面裸奔——没有判据守 Update 维的正确性。

### 0.2 账本 verified 覆盖（`.self-upgrade/ledger.jsonl`）

| 指标 | 值 |
|------|------|
| total_rows | 217 |
| verdict=verified | 77 |
| verdict=upgraded+verified | 87 |
| distinct_tasks_mentioned | 76 |
| tasks.json 总题数 | 53 |

**读数**：verified 覆盖 77/53（145%，含重复 verified 行），upgraded+verified 87/53（164%）。账本 verified 覆盖**已充足**（非 summary 旧读数 13/25——该读数是历史时点，当前已 77）。

**结论**：账本 verified 补全**不再是缺口**。本方案不将其列为待办。

### 0.3 重派诊断回灌（`scripts/self-upgrade-loop.ts`）

`diagnose()` 函数（行 200-322）生成四段机械诊断：
1. 编译器报错（tsc --noEmit）
2. 未使用符号（tsc --noUnusedLocals）
3. 判据失败详情（vitest --reporter=json）
4. 围栏结论（pickFenceEvidence）

诊断通过 `--feedback-file` 回灌下一轮派单（行 739-740）。

**现状**：诊断回灌机制**已存在且完整**。summary 旧读数"重派不带诊断"是历史时点，当前代码已修复。

**残留风险**：`agent-verify`（Update 维唯一题）的诊断是否真正覆盖 Update 维语义——需人验证判据 `tests/self-upgrade/agent-verify.test.ts` 是否守住"改完必须验"的 Update 语义。这是题集层面的缺口，不是诊断回灌机制的缺口。

## 1. 方案

### 1.1 Update 维题集补全（唯一待办）

**目标**：Update 维从 1 题（已 done）补到 ≥3 题，守住闭环最后一环（r → Update → π'）。

**建议新增题**（3 题，均 `strengthens: Update`）：

| # | 题名 | 缺口 | allowed | judge |
|---|------|------|---------|-------|
| U1 | update-chain-evidence | Update 维 r→π' 链路无判据：π 版本变更必须由判决 r 驱动，不能自述通过 | `src/services/agent/update.service.js` | `tests/self-upgrade/update-chain-evidence.test.ts` |
| U2 | policy-version-monotonic | π 版本号必须单调递增，回滚必须留痕（rolled_back 行），不能静默覆盖 | `src/services/agent/update.service.js` | `tests/self-upgrade/policy-version-monotonic.test.ts` |
| U3 | update-inject-budget | 经验注入有预算上限（maxLessons/maxChars），超限必须裁剪而非静默丢弃 | `src/services/agent/update.service.js` | `tests/self-upgrade/update-inject-budget.test.ts` |

**边界**：
- 只改 `allowed` 清单内的文件，不改判据、不改其它服务
- 新文件 ≤300 行（行数棘轮闸）
- 判据由人撰写（attribution=human），落在 `tests/self-upgrade/`
- 判据草案先落 `server/candidates/`，promote 后进 `tests/`
- 围栏判绿后由人 promote 成 done 并补 verified 账本行

**依据**：
- `update.service.ts` 是 Update 维唯一实现（297 行，D2 域）
- 现有题集 0 题守 Update 维——`agent-verify` 守的是"改完必须验"的 Act 语义，不是 Update 维的 r→π' 链路语义
- 进化产品面板的 `getProductCoverage` 读 `dimensionCoverage()` 返回 `update:1`——这个 1 就是题集 Update 维的题数，暴露了缺口

### 1.2 重派诊断回灌（已闭环，无需新增）

**结论**：`diagnose()` 机制完整，四段诊断齐全，回灌路径畅通。**无需新增工作**。

**人需验证**：`agent-verify` 判据是否真正守住 Update 语义（不是 Act 语义）。若判据名实不符，人修正判据（attribution=human）。

### 1.3 账本 verified 补全（已闭环，无需新增）

**结论**：verified 77/53，覆盖充足。**无需新增工作**。

**注**：summary 旧读数 13/25 是历史时点，当前实测 77。本方案以实测为准。

## 2. 实施清单（人执行）

| # | 动作 | 域 | attribution |
|---|------|----|-------------|
| 1 | 在 `self-upgrade/tasks.json` 新增 U1/U2/U3 三题（`strengthens: Update`） | D4 | human |
| 2 | 撰写三份判据草案，落 `server/candidates/` | D4 | human |
| 3 | promote 判据到 `tests/self-upgrade/` | D4 | human |
| 4 | 派单落地实现（围栏判绿后） | D2 | auto-adopt |
| 5 | promote 成 done + 补 verified 账本行 | D4 | human |

## 3. 不纳入本方案的事项

- **结晶化**：skill 阶段 6，用户未提及，另行处理
- **D3 scheduler_config DB 持久化**：已实现并验证（migration 013 + `config/scheduler-config.ts` + `app.ts` 接线）
- **F1 路由修复**：已修复并运行时验证通过
- **大赛打包**：大赛已结束，取消

## 4. 数据口径

- tasks.json 实测：2026-12-01，node 统计 `strengthens` 分布
- ledger.jsonl 实测：2026-12-01，node 解析 JSONL 统计 verdict 分布
- self-upgrade-loop.ts 实测：行 200-322 diagnose() 函数，行 739-740 feedback 回灌