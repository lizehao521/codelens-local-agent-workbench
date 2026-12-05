# CI 覆盖缺口 → E2E / 变异探针 / 围栏 本地草案（2026-12-05）

> draft-only 说明：本文件与 `docs/agent/ci-e2e-fence.draft.yml` 均为**本地草案**。
> 本轮（RSI/π 遗留清仓 C4）**不推送、不启用、不写「CI 已跑」**。启用需人批。

## 1. 现状缺口

- 主 CI（`.github/workflows/ci.yml`）只有两个 job：`client`（tsc + vitest + ui-static + browser e2e via `npm run test:acceptance`）与 `server`（typecheck + acceptance + krsi + ci-guards）。
- 任务基线口头记录为「只有 ci.yml」，但实盘 `.github/workflows/` 目录还有一份 `e2e.yml`（仅 `workflow_dispatch` + 每日 `schedule`，串行构建 client/server + playwright + `bash scripts/e2e.sh`，`E2E_PORT=18080`）。它**不在 push/PR 门禁里**，是定时/手动的旁路，故主 CI 对以下三类仍无阻塞性覆盖：
- **端到端（e2e）**：`scripts/e2e.sh` 是完整构建 + 起服务 + 浏览器级断言，耗时长、有端口与渲染差异，目前不在 push/PR 主 CI 内。
- **变异探针（mutation-probe）**：`scripts/mutation-probe.mjs`（仓库根）改坏源码验证判据判别力，要求靶子 git-clean、超时 180s，完全在 CI 之外。
- **自我升级围栏（fence）**：`server/scripts/check-self-upgrade.mjs --package=server --allowed=... --judge=... --full` 校验受保护路径 sha256 与判据，仅在本地/派单时跑，CI 不跑。
- 结论：e2e、变异探针、围栏三块均在 CI 之外，缺口属实；本草案把三者做成可手动触发的观测 job。

## 2. 草案结构

- 文件：`docs/agent/ci-e2e-fence.draft.yml`（**放 docs/agent/，不进 .github/workflows/**）。
- 触发：仅 `workflow_dispatch`（不挂 push / pull_request）。
- 三个独立 job：`e2e` / `mutation-probe` / `fence`，均 `runs-on: ubuntu-latest`、node 22、`continue-on-error: true`（观测，不阻塞）。
- `e2e`：checkout + setup-node + `npm ci`（server/client）+ `npx playwright install --with-deps chromium`（client）+ `bash scripts/e2e.sh`。
- `mutation-probe`：checkout + setup-node + server `npm ci` + `node scripts/mutation-probe.mjs`（注释：靶子须 git-clean，dirty 时 SKIP 不算通过）。
- `fence`：checkout + setup-node + server `npm ci` + `node scripts/check-self-upgrade.mjs --package=server --allowed=<示例> --judge=<示例> --full`（示例取自 tasks.json 首条 code-check 任务；示例参数按题替换）。

## 3. 启用步骤

1. 复制 `docs/agent/ci-e2e-fence.draft.yml` 到 `.github/workflows/`（例如 `ci-e2e-fence.yml`）。
2. 逐 job 去掉 `continue-on-error: true`，使其成为阻塞门禁。
3. 由人评审触发条件（是否接 push / pull_request）与 `fence` 的 `--allowed / --judge` 具体参数。
4. 注意：当前目录已有 `e2e.yml`，启用前先决定与之合并还是替换，避免同一 e2e 重复跑。

## 4. 风险

- **e2e 构建耗时**：client + server 全量 build + 起服务 + 浏览器，单次可达数十分钟，易拖长 CI 并触发超时。
- **探针要求 git-clean**：工作区脏时探针 SKIP，SKIP 不等于通过；CI checkout 后须保证无未提交改动，否则判别力被静默跳过。
- **围栏参数按题变化**：`--allowed / --judge` 每条任务不同，硬编码单一示例不能覆盖全部任务，需按题替换或改为遍历。
- **跨平台渲染差异**：e2e 有浏览器渲染/字体/端口差异，Linux runner 与本机结果可能不一致。
- **目录现状与任务记忆不符**：`.github/workflows/` 实有 `ci.yml` + `e2e.yml` 两份，非「只有 ci.yml」；建议人工核对 `e2e.yml` 的来源与去留（本轮未动）。

## 5. 边界声明

本轮仅新增两处草案文件，**不推送、不 commit、不启用 workflow、不改 `.github/workflows/` 任何文件、不删任何文件**。`e2e.yml` 的既有存在仅为如实记录，未做处理。
