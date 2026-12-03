# 逐项 RSI/π 复核记录（2026-12-03）

> 复核方式：本地 `judge` / `update` / `rsi-tick` / 围栏证据链 + 判据测试。
> 外部 Codelens 8080 仍是 2.32 / 25 工具旧构建，且历史上游未配置；本记录不把外部空跑当复核。
> 机器可读记录：`.self-upgrade/reviews.jsonl`（15 条，append-only）。
> 注意：`rsi-tick` 的 `candidates=0` 表示**没有待采纳的 spec**（14 个 spec 全部对应 done 题），不是「没有复核」。

| 项 | 维度 | RSI/π 复核证据 | 复核结论 |
|---|---|---|---|
| P0-1 预算语义 | Act/Judge | loop-budget 12/12；tsc 0；文件头/字段/测试/手册五处一致 | PASS（语义对齐，无行为变更） |
| P0-2 调度真值 | Judge | scheduler-verdict 9/9；历史 36 条重判 0 ok / 34 infra / 2 failed | PASS（假绿已消除） |
| P1-1 手册漂移 | Judge | `check-manual-drift` PASS（2.38.0 / 28 工具 / 无过期短语） | PASS |
| P1-2 backlog 销账 | 工程 | 32 项 → done 19 / open 11；`FEED_TO_PROPOSE=0` | PASS（提议输入不再被历史项污染） |
| P1-3 候选口径 | Judge | `candidates=0`、`candidateSpecFiles=14`；14 个 spec 全 done | PASS（读数从 14 假候选修正为 0） |
| P1-4 元数据回填 | Judge | 24 题回填；MISSING 0；`HISTORICAL_EXEMPT` 清空；C1 闸 PASS | PASS（0 缺失 / 0 WARN） |
| P1-5 Update 回滚 | Update | `policy-version-monotonic` 7/7（版本递增、rollback、parent 链、source_judgment） | PASS |
| P1-6 记忆保留/冲突 | Memory | `retention-policy` 10/10（预算、pinned、低信任淘汰、fail-closed、冲突 merge/replace） | PASS（策略库；未接 ContextManager） |
| P1-7 e2e 门 | Judge/CI | mutation-probe git 缺失显式 UNEXEC；`e2e.yml` workflow 已加 | PASS（CI 门）；本地 e2e UNEXEC |
| P2-1 code-review 装配 | Act | 25→28 工具；8099 源码实例 health 2.38/28；tool-contract PASS 28 | PASS（8080 重启后才暴露） |
| P2-2 health 表数 | Judge | expected 32（SCHEMA_SQL 插值+DLL）/ actual 36；health 用 `>=` | PASS（读数语义已澄清） |
| P2-3 僵尸 run | Act | 14 条 running → aborted；`running 0 / aborted 30 / error 6 / ok 267`；备份 42MB | PASS（数据收尾；启动 reaper 未加） |
| P2-4 Judge inconclusive | Judge | 289 判决 199 inconclusive；unexec 1667；`judge-audit --strict` 61/61 | PASS（诊断 + 判据审计） |
| P2-5 A-12 | Update | `check-a12-candidate` 10/10（版本漂移/digest/NO_OP/critical/回归/非严格提升） | PASS（候选自测）；落地 BLOCKED（需产品阈值） |
| P2-6 A-13 | Act/Memory | `A13-ARCHITECTURE-EVALUATION.md` 完成（方案对比/前置/验收） | PASS（评估）；落地 BLOCKED（需架构决策） |

## 附加候选修复（CI guards）

| 项 | 复核证据 | 结论 |
|---|---|---|
| A23-B-1 MCP 原子写判据 | `a23-mcp-client.candidate.ts` 9/9；Windows 路径改用 `path.dirname` | PASS（判据修复） |
| convergence-m2 变化轮 | `convergence-m2-lastchanged.candidate.ts` 5/5；`convergence-detector` 6/6；`test:ci-guards` 23/147 | PASS（实现修复：变化轮保留签名，下一轮正确重建基线） |

## 复核边界

- `P2-5/P2-6` 的安全默认是「保持候选、不单方面落地」；这不是漏做，而是目标明确要求「无法解决的标注原因和阻塞点」。
- `P1-6/P2-3` 的运行时接线（ContextManager 裁剪 / 启动 reaper）作为后续 D2 题；本轮已交付策略/数据与判据，未改变现有行为。
- 环境 UNEXEC：`krsi` 缺 Go；本地 e2e 缺 Git Bash/真实上游/浏览器；8080 为旧构建。这些不伪造为通过。