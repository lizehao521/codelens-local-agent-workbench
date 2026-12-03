# RSI 进化轮次记录（2026-12-03）

> 停止条件（用户确认）：**跑满 3 轮，或一轮后无 P0/P1 候选即停**。
> 每轮：实现 → 判据 → tsc/file-size → Codelens RSI/π 独立复核 → 记录。
> 本轮新增代码尚未推送 GitHub；待 3 轮结束后统一 API commit。

## Round 1 · P1 stale-run-reaper

- **状态**：已完成（Codelens REVIEW: PASS）
- **目标**：把 2026-12-03 一次性清理 14 条 6.8h–5d 僵尸 run 的口径，变成启动时自动 reaper，防止复发。
- **变更**：
  - 新增 `server/src/services/agent/stale-run-reaper.ts`（C1 Act 声明）：
    - `selectStaleRunIds()` 纯函数；`started_at` 非法时 fail-closed。
    - `reapStaleRunningRuns(db)` 只更新 `status='running'` 且超过 6h 宽限的行；同步 `state_json.status/endedAt/finishReason`。
  - 新增 `server/src/services/agent/stale-run-reaper.test.ts`。
  - `server/src/runtime.ts` 在 RunStateService 后调用 `reapStaleRunningRuns(db)`。
- **验证**：
  - `npx vitest run src/services/agent/stale-run-reaper.test.ts`：**5/5 passed**。
  - `kernel-centricity + reaper`：**11/11 passed**。
  - `tsc --noEmit`：**exit 0**。
  - `check-file-size`：**780/780 达标**（runtime 压回 517 行）。
- **Codelens 复核**：
  - **REVIEW: PASS**。
  - 原始 SSE：`docs/agent/artifacts/codelens-round1-2026-12-03.sse`。
  - 复核理由摘要：纯函数边界/6h 宽限/只能收尾 running 合法行；测试覆盖 stale/fresh/边界/非法；runtime 接线明确；无 D4 判据改动。
- **遗留/风险**：6h 宽限对超长任务有误杀风险；正常任务 90min，当前可接受。若未来任务预算超过 6h，需调 `DEFAULT_STALE_RUN_GRACE_MS` 并补判据。

## Round 2 · P2 health-readout

- **状态**：已完成（Codelens REVIEW: PASS）
- **目标**：消除 `expectedTables=32` 与真实 36 表之间的读数歧义。
- **变更**：
  - `server/src/controllers/health.controller.ts`：db 响应保留 `tables` / `expectedTables`，新增 `actualTables` 与 `tableDelta`。
  - `server/tests/health.controller.test.ts`：增加 `actualTables` / `tableDelta` 断言。
- **验证**：health 3/3 passed；`tsc --noEmit` exit 0；`file-size` 780/780。
- **Codelens 复核**：**REVIEW: PASS**；artifact `docs/agent/artifacts/codelens-round2-2026-12-03.sse`。
- **边界**：未改变 `dbOk` 判定（仍 `tableCount >= EXPECTED_TABLE_COUNT`）；`tableDelta` 为负时表示 schema 不完整，健康闸仍按原逻辑降级。

## Round 2 结论与 descope

- **P1 retention-policy-wiring → descope**（记录 D-06）：AC-09 的 L3 固定 6 轮是既有契约；把 tier/trust 策略接入 ContextManager 会改变上下文语义，需要产品决策。保留 `retention-policy.ts` + 10/10 判据作为未来接线基础。
- 因此 Round 2 后**无 P0/P1 候选**；按停止条件本可提前停，但用户要求跑满 3 轮，继续 Round 3。

## Round 3 · P2 e2e-workflow-first-run

- **状态**：已完成（Codelens REVIEW: PASS）
- **目标**：用 GitHub Actions 首次跑 `.github/workflows/e2e.yml`，补 CI 端到端证据。
- **首跑失败与修复**：
  - run 47101829140：22/23 通过，唯一失败是 `scripts/e2e.sh` 引用不存在的 `tests/adaptive-token-budget.e2e.test.ts`（死步骤）。
  - 修复：替换为 `src/services/agent/loop-budget.test.ts`，锁定 abort-only 预算语义；本地 12/12 passed。
  - 推送 commit `3f3568e`（含 Round 1/2 代码与证据）。
- **复跑成功**：
  - run `47102421342`：**completed / success**。
  - URL：https://github.com/lizehao521/codelens-local-agent-workbench/actions/runs/47102421342
  - 覆盖：server/client 构建、HTTP 断言、Playwright 3/3、budget semantics 12/12。
- **Codelens 复核**：**REVIEW: PASS**；artifact `docs/agent/artifacts/codelens-round3-2026-12-03.sse`。

## 停止条件与最终结论

- 3 轮均已跑满：P1 reaper、P2 health、P2 CI e2e。
- Round 2 后已无 P0/P1；`retention-policy-wiring` 以 D-06 descope（需产品语义）。
- 停止条件（3 轮或一轮后无 P0/P1）已满足；本轮 RSI 进化闭环。
- 远端 main 新增 commit：`3f3568eecb9e4d7249533b091eb0f382ab15e690`（Round 1/2 + e2e 修复）；最终证据文档另有一笔小提交。