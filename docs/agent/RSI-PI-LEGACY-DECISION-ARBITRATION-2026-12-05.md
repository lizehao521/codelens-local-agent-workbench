# RSI/π 遗留决策仲裁（2026-12-05）

> A = Codelens 8080（决策批 D，产物 `RSI-PI-LEGACY-DECISIONS-2026-12-05.md`）。
> B = Codelens 8081（红队，模型 group/group-2；原始复核 `RSI-PI-LEGACY-DECISION-REVIEW-2026-12-05.md`，overall=FAIL，2 REFUTE）。
> 督导仲裁按「B 指出的证据/越权优先复核，不转嫁用户」。

## 1. 逐项仲裁

| ID | B 判定 | 督导仲裁 | 最终 backlog 状态 | 依据 |
|---|---|---|---|---|
| `judge-semantic-layer` | CONFIRM（defer 合法，但触发依赖预算批准） | 接受决策；defer 不等于已实现，回退为 **open（defer-with-trigger）** | open | 决策词与触发条件在案；不建管线 |
| `no-pixel-baseline` | REFUTE（称 126,407B 与 baseline 513 对不上） | **驳回 B 的 REFUTE**：baseline 513 是受保护文件件数，不是 PNG 字节数；B 混淆了两个量纲。像素试点已实测：无 env=1 skipped（exit 0）、env=1 1 passed（exit 0）；快照 `home-initial-win32.png` 126,407B 与 artifacts 源字节一致 | resolved-by-codelens | 证据链成立；gated pilot 默认不影响主 e2e |
| `ci-e2e-fence-gap` | REFUTE（草稿未激活却标 resolved，缺口原样） | **采纳 B 的 REFUTE**：draft 不构成覆盖闭合；回退为 **open（defer-pending-push）** | open | D 的 `.github/workflows/e2e-observability.yml` 已归档到 `docs/agent/artifacts/ci-drafts/e2e-observability-D.yml`，C4 草案 `docs/agent/ci-e2e-fence.draft.yml` 保留；均未 push/未跑 CI |
| `checkpoint-default-off` | CONFIRM | 接受；维持默认关闭 | resolved-by-codelens | 零变更、无越权 |
| `dsh-tools-not-installed` | CONFIRM（但 resolved 应为 blocked-external） | 接受 B 的状态批评：回退为 **open（external-unavailable）** | open | 19 工具依赖外部 DSH 宿主，未安装 |
| `rollback-inv2-frozen` | CONFIRM | 接受；维持冻结 | resolved-by-codelens | 未解封、未改代码 |

## 2. 仲裁结论

- **B overall=FAIL 保留为证据**；仲裁结果：1 项 REFUTE 采纳（ci-e2e），1 项 REFUTE 驳回（pixel，B 证据前提错误），3 项 CONFIRM，1 项 CONFIRM 但状态纠正（dsh）。
- **最终 backlog**：3 项 resolved-by-codelens（no-pixel-baseline / checkpoint-default-off / rollback-inv2-frozen）+ **2 项 open**（judge-semantic-layer defer、ci-e2e-fence-gap defer-pending-push）；`dsh` 已由用户指示移除（dropped-by-user）。open=2。
- **可自动推进部分**：像素门控、状态回写、CI 本地草稿、决策文档均已落地；**不能自动推进部分**（语义管线预算、CI 推送激活、DSH 宿主）如实保留 open 与前置，不冒充 PASS。

## 3. 复验证据

- pixel：无 env `1 skipped` exit 0；`CODELENS_VISUAL_PIXEL=1` `1 passed` exit 0；全 e2e 目录 `4 passed + 1 skipped` exit 0。
- backlog JSON：open=2；其余 done 23 / resolved-by-codelens 4 / dropped-by-user 1 / adopted 1 / convention 1。
- 完整 acceptance（早前）：319 文件 / 2884 passed / 0 failed / 0 skipped，exit 0。
- 围栏：重锚后 513/513 零改动 + JUDGE_VERDICT=pass。
- B 模型备注：8081 的 group/group 对长决策只出 reasoning 无 content；本次 B 复核使用 group/group-2 且 64k 输出预算，已如实记录。

## 5. 用户裁决（2026-12-05）

- 用户指示：**DSH 外部宿主项去掉**。`dsh-tools-not-installed` 已在 backlog 标为 `dropped-by-user`（droppedAt/Reason 在案），C5 清单 `DSH-EXTERNAL-BLOCKERS-2026-12-05.md` 保留为参考，不再计入 open。
- 最后剩余 **2 项 open**：
  - `judge-semantic-layer`：L2 语义判据提案在案；`defer-with-trigger`，需标注预算 / LLM 评审预算获批才进 P1 影子；不建管线、不改 required。
  - `ci-e2e-fence-gap`：本地 CI 观测形草稿在案；`defer-pending-push`，需用户确认 push 并实际启用/跑通 CI；当前未激活、缺口仍在。
## 4. 草稿收敛（督导）

- 两份 CI 草稿统一归档：D 的 `.github/workflows/e2e-observability.yml` → `docs/agent/artifacts/ci-drafts/e2e-observability-D.yml`；C4 的 `docs/agent/ci-e2e-fence.draft.yml` + `CI-E2E-FENCE-DRAFT-2026-12-05.md` 保留为引用草案。
- `.github/workflows/` 恢复为原状（仅 `ci.yml` + `e2e.yml`），避免未获 push 批准的草稿被误当作已启用门禁。
- C5–C7 决策文档均为提案/前置登记，未改代码或默认值；backlog 仍按仲裁结果保留 3 项 open。