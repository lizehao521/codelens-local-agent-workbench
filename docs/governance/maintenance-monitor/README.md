# 维护监控模式 · 基线与告警规则

> 状态：HEALTHY ｜ 基线版本：R3（2026-12-05）｜ 上游：`autonomous-regression-r3` 终局复核 PASS

本体内核架构扩散全栈工程 RSI/π 递回归收敛后，系统从「主动攻坚」转入「持续监控 + 漂移告警 + 按需升级」。
本目录是这套监控机制的**基线与告警规则**随仓库留档，便于任何人复现巡检口径。

## 文件

| 文件 | 作用 |
|---|---|
| `spec.md` | 规约：模式定义、检查项判定、状态语义、升级触发条件、当前基线、已知遗留 |
| `baseline.json` | 机器可读基线：`overall` / 8 项检查明细 / CI 判据计数 / version / HEAD |
| `monitor.mjs` | 巡检脚本：只读巡检 + 基线对比 + 漂移告警，退出码 `0/1/2` |

## 当前基线（一句话）

`overall=HEALTHY`，8 项检查 7 通过 + 1 观察（`coverage-floor` UNEXEC），
CI 判据 **46 文件 / 334 测试全绿**，version `2.75.0`。

## 告警规则（速查）

| 检查项 | 类别 | 通过条件 | 失败含义 |
|---|---|---|---|
| `ci-guards` | 阻断 | CI 判据全绿、0 failed | 判据回归/被破坏 |
| `server-tsc` | 阻断 | `tsc --noEmit` 0 错误 | 类型退化 |
| `arch-drift` | 阻断 | 架构哨兵 exit 0 | 文档漂移/篡改 |
| `file-size-ratchet` | 阻断 | 行数棘轮 exit 0 | 越线/清单孤儿 |
| `candidate-include-integrity` | 阻断 | CI include 的候选文件全部存在 | 悬空引用 |
| `service-health` | 阻断(DOWN) | `/api/health` ok 且 db.ok | 服务不可用 |
| `coverage-floor` | 观察 | coverage 报告存在 | UNEXEC，不计 DRIFT |
| `git-state` | 信息 | 恒通过 | 只读记录 HEAD/未提交数 |

**状态语义**（防橡皮图章）：`OK` 真通过 · `FAIL` 真实退化计入 DRIFT(exit 1) ·
`UNEXEC` 检查不可执行但不算代码漂移(单列告警) · `DOWN` 服务不可达(exit 2) ·
`BASELINE_DRIFT` 绝对健康但相对基线 ci_files/ci_tests/version 变化(exit 1)。

## 升级触发（何时重开递回归）

1. 任一阻断类检查 `FAIL`；
2. 基线漂移方向为退化（CI 测试数下降、版本回退、判据文件消失）；
3. 服务连续两轮 `DOWN`；
4. 累计 ≥2 个 `UNEXEC` 且持续 ≥2 轮。

CI 测试数**上升**（新增判据）属正常演进，确认后更新基线即可。

## 执行

```bash
cd docs/governance/maintenance-monitor
node monitor.mjs --baseline=baseline.json --out=history/$(date +%Y%m%d).json
# 退出码：0=健康 / 1=漂移需关注 / 2=服务 DOWN
```

## 已知遗留（非本轮引入，已取证）

- **coverage-floor UNEXEC**：全量 `npm run test:coverage` 有 3 个既有失败
  （`checkpoint.service` / `dfx.validation` / `merge.service`），均不在 CI 判据白名单；
  vitest 有失败时不写 coverage 产物 → 覆盖率地板结构性 UNEXEC。
  属 2.75.0 升级前既有状态，修它属产品决策范畴，递回归不越权处理。
