# RSI/π 遗留清仓交接单（2026-12-05）

> 用户指令：把遗留与阻塞问题交给 Codelens，由 RSI/π 内核去解决。
> 原则：逐项、不跳项、不并行；可自动项直接落地并验证；不可自动项写清阻塞与所需决策；不伪造证据。

## 0. 环境阻塞

| ID | 现状 | 交给 Codelens 的目标 |
|---|---|---|
| `E1 portablegit-restore` | WorkBuddy 内置 PortableGit 随宿主更新消失；git 不在 PATH；clean-only 变异探针/本地 e2e 受限 | 在 `server/workspace/.tools/portablegit` 恢复**会话本地**便携 Git（不全局安装、不持久改 PATH），`git --version` 可用即止；失败则记录下载/解压阻塞 |

## 1. 遗留项（`server/self-upgrade/backlog.json` open）

| ID | size | 现状 | 期望裁决 |
|---|---|---|---|
| `judge-mutation-probe` | 中 | 已由本轮 N3 实质解决（探针存在；4+2 漂移修复；6/6 `--only` KILLED；反向控制 exit 2） | 回写 `status=done` + resolved 证据，避免重复派单 |
| `agent-loop-e2e-unexec` | 小 | 本地 `scripts/e2e.sh` 已 23/0 PASS（含 Playwright）；CI 内 e2e 仍缺 | 回写 `resolved-by-codelens`（本地证据），并注明 CI 门仍属 `ci-e2e-fence-gap` |
| `implement-first-green-fastpath` | undefined | why/blockedBy 为空 | 先补全 why/影响面，再判定可自动实现或需产品决策 |
| `reissue-no-diagnosis` | 中 | 跨运行重派不注入上轮诊断书 | 评估并给最小实现方案；可在 D4 scripts 下由人授权落地 |
| `unexec-third-state` | 中 | UNEXEC 与 FAIL 同桶 | 评估判据三态改造的边界与回归风险；给方案或阻塞 |
| `judge-semantic-layer` | 大 | 无 L2 语义判据 | 给架构方案/前置与风险，不强行实现 |
| `no-pixel-baseline` | 大 | 无视觉回归基线 | 给工具链与基线录制方案（Playwright 可用）；不强行全量 |
| `ci-e2e-fence-gap` | 中 | CI 不跑 e2e/探针/围栏 | 给本地 workflow 补丁草案；推送需用户确认，不在本轮推送 |
| `dsh-tools-not-installed` | 大 | 19 工具依赖 DSH 宿主 | 明确外部宿主阻塞与配置清单；不伪造可调用 |
| `checkpoint-default-off` | 中 | 产品刻意默认关闭 | 给产品决策请求，不改默认 |
| `rollback-inv2-frozen` | 大 | 安全红线冻结 | 仅登记，不改冻结；给解封所需人工条件 |

## 2. 本轮 Codelens 只做三件事（有界）

1. `E1`：恢复会话本地 PortableGit（能跑 `git --version` 即可；不做全局安装）。
2. 回写 `judge-mutation-probe`、`agent-loop-e2e-unexec` 两项状态与证据（保持 JSON 合法、顺序不变）。
3. 写 `docs/agent/RSI-PI-LEGACY-PLAN-2026-12-05.md`：对其余 9 项逐项给「分类 + 最小下一步 + 验证口径 + 阻塞/决策请求」，不实现大改造。

## 3. 禁止

- 不 `git push` / 不 commit / 不全局安装 / 不持久改 PATH。
- 不伪造未执行证据；不把 UNEXEC 写成 PASS。
- 不改 `tasks.json` / ledger / 判据；backlog 改动按 `attribution=human` 记录。