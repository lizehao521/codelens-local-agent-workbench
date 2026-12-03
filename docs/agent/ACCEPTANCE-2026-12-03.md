# Acceptance / 验证矩阵（2026-12-03）

> 官方入口：`cd server && npm run test:acceptance`。
> 结果：**exit 2**，停在 `test:krsi`（缺 Go，UNEXEC）；其前的 typecheck 与全量 vitest 已通过。
> 本文件记录每个子闸的原始结论，避免把「整条 acceptance 失败」误读成「所有子闸失败」。

## 1. 官方 acceptance 结果

| 子闸 | 结果 | 证据 |
|---|---|---|
| `typecheck` | PASS | `tsc --noEmit` exit 0 |
| `vitest run`（server） | PASS | **283 文件 / 2702 passed / 3 skipped / 0 failed** |
| `test:krsi` | **UNEXEC** | 找不到 Go：`<GOROOT>/bin` 未在 PATH；exit 2 |
| `check:suite-floor` | PASS | 3/3 PASS |
| `check:task-metadata` | PASS | 63 题 / 0 缺失 / 0 WARN |
| `check:tool-contract` | PASS（8099 源码实例） | 28 工具，规范名/线上名/历史记录一致；8080 仍是旧 25 |
| `check:file-size` | PASS | **778/778 达标，0 越线** |
| `check:runtime-view` | SKIPPED | 视图未部署，exit 0 |

## 2. 附加验证

| 闸 | 命令 | 结果 |
|---|---|---|
| client 全量 | `cd client && npm test` | **26 文件 / 220 passed**，exit 0 |
| 判据审计 | `node server/scripts/judge-audit.mjs --strict` | **61/61 PASS**，exit 0 |
| RSI 契约 | `cd server && npm run check:rsi-contract` | **14 项 PASS** |
| CI 对抗判据 | `cd server && npm run test:ci-guards` | **23 文件 / 147 passed**，exit 0 |
| A-12 候选自测 | `npx tsx scripts/check-a12-candidate.mjs`（根）与 `cd server && npx tsx scripts/check-a12-candidate.mjs` | **10/10 PASS**，两处 cwd 均可跑 |
| 手册哨兵 | `node scripts/check-manual-drift.mjs` | PASS（2.38.0 / 28 工具） |
| RSI 读数 | `node scripts/rsi-tick.mjs --json` | 63 done / 0 pending / 320 行 / verified 63/63 / candidates 0 |

## 3. 环境 UNEXEC / 外部动作

- **本地 e2e**：`bash` 不在 PATH；`wsl` 存在但未安装发行版。`scripts/e2e.sh` 无法本地执行。已新增 `.github/workflows/e2e.yml`（workflow_dispatch + nightly，`E2E_PORT=18080`），首次运行需 GitHub Actions 触发。
- **8080 运行态**：仍是 2.32 / 25 工具旧构建。28 工具已在 8099 源码临时实例验证（health 2.38.0 / 28 tools / tool-contract PASS）。重启 8080 属外部进程持久化动作，需用户确认，未擅自执行。
- **krsi**：缺 Go，属于工具链环境，不是代码回归。

## 4. 本轮修复的 CI 失败

- `candidates/a23-mcp-client.candidate.ts`：判据用 `/` 截 Windows 路径导致 ENOENT；改为 `path.dirname`，9/9 PASS。
- `candidates/convergence-m2-lastchanged.candidate.ts`：暴露「变化轮后未保留签名，下一轮未重建基线」的真实缺陷；`convergence-detector.ts` 改为始终保留本轮签名、变化/重置后正确清零；convergence 回归 6/6、候选 5/5、CI guards 23/147 全绿。

## 5. 结论

- 代码/判据/静态闸：**全部可执行部分通过**。
- 官方 acceptance 的唯一失败点是环境缺 Go（UNEXEC），不是代码失败。
- e2e 与 8080 运行态是外部/环境动作，已如实标注，未伪造通过。- **Codelens 独立复核：REVIEW: PASS**（8080 + 3425 网关，runId `fe07312d-a0ec-4455-a494-8522667af009`；原始 SSE `docs/agent/artifacts/codelens-review-2026-12-03.sse`）。