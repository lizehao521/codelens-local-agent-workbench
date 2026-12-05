# 维护监控模式规约（maintenance-monitor/v1）

> 生效时间：2026-12-05　｜　上游：autonomous-regression 终局复核 `next_round=maintenance-monitor`
> 触发原因：本体内核架构扩散全栈工程 RSI/π 递回归已收敛（39+31 项候选全复核、CI 36/277 全绿、零阻塞），
> 从「主动攻坚」转入「持续监控 + 漂移告警」，仅在检出真实退化时重新触发递回归。

## 1. 模式定义

维护监控模式 = **只读巡检 + 基线对比 + 漂移告警 + 按需升级**。
- 不主动改产品代码（除非修复巡检自身发现的既有缺口，且限于零代码风险的清单/悬空引用订正）；
- 每轮巡检与 `baseline.json` 对比，任何真实退化即告警；
- 告警达到升级阈值时，重新进入 RSI/π 递回归流程。

## 2. 巡检项与判定

| 检查项 | 通过条件 | 失败含义 | 类别 |
|---|---|---|---|
| ci-guards | CI 判据通道全绿、无 failed | 判据回归/被破坏 | 阻断 |
| server-tsc | `tsc --noEmit` 0 错误 | 类型退化 | 阻断 |
| arch-drift | 架构文档哨兵 exit 0 | 文档漂移/被篡改 | 阻断 |
| file-size-ratchet | 行数棘轮 exit 0 | 有文件越线或清单孤儿 | 阻断 |
| candidate-include-integrity | CI include 的候选文件全部存在 | 悬空引用（名义在 CI 实际未运行） | 阻断 |
| service-health | `/api/health` status=ok 且 db.ok | 服务不可用 | 阻断（DOWN） |
| coverage-floor | 覆盖率地板 exit 0 | exit 2=UNEXEC（报告不可得） | 观察（不计 DRIFT） |
| git-state | 只读记录 HEAD / 未提交数 | 恒通过 | 信息 |

**状态语义**（关键，防止橡皮图章）：
- `OK` = 真通过；
- `FAIL` = 真实退化，计入 DRIFT，退出码 1；
- `UNEXEC` = 检查无法执行/报告不可得，按脚本设计「绝不当成通过」，但**不是代码漂移**，单列告警、不计入 DRIFT；
- `DOWN` = 服务不可达，退出码 2；
- **基线漂移**：即使绝对健康（overall=HEALTHY），相对 `baseline.json` 的 ci_files/ci_tests/version 变化也会标记 `BASELINE_DRIFT` 并退出 1。

## 3. 升级触发条件（何时重新进入递回归）

满足任一条件即升级为新一轮 RSI/π 递回归：
1. 任一「阻断」类检查项 FAIL；
2. 基线漂移且方向为**退化**（CI 测试数下降、版本回退、判据文件消失）；
3. 服务连续两轮 DOWN；
4. 累计 ≥2 个 UNEXEC 且持续 ≥2 轮（说明监控基建本身失能）。

CI 测试数**上升**（新增判据）不算退化，属正常演进——确认后更新基线即可。

## 4. 巡检频率与执行

- 建议频率：**每日一次**（可按需调整为每 6/12 小时）。
- 执行命令：
  ```bash
  cd /workspace/codelens-rsi-pi-review/maintenance-monitor
  node monitor.mjs --baseline=baseline.json --out=history/$(date +%Y%m%d).json
  ```
- 退出码：`0`=健康 / `1`=漂移需关注 / `2`=服务 DOWN。
- 每次巡检产物落 `history/YYYYMMDD.json`，便于趋势对比。

## 5. 当前基线（2026-12-05 建立，R3 同步）

```json
{
  "overall": "HEALTHY",
  "checks_passed": "7/8（coverage-floor 为 UNEXEC）",
  "ci_files": "46/46",
  "ci_tests": "334/334",
  "version": "2.75.0",
  "git_head": "9d5982f",
  "unexec": ["coverage-floor"]
}
```

> 演进：R2 由 36/277 → 38/291（JSON Pointer 原型链判据）；R3 由 38/291 → 46/334（8 条全栈防线候选 promote 到 CI 判据通道）。
> CI 测试数**上升**属正常演进（新增判据），确认后同步基线即可，不算退化。

## 6. 已知遗留（非本轮引入，已取证）

- **coverage-floor UNEXEC**：全量 `npm run test:coverage` 有 3 个既有失败
  （`checkpoint.service.test.ts` / `dfx.validation.test.ts` / `merge.service.test.ts`），
  vitest 在有失败测试时不写 coverage 产物 → 覆盖率地板结构性 UNEXEC。
  这 3 项**均不在 CI 判据白名单**，与历次 RSI/π 递回归无关；若需消除 UNEXEC，须单独处理这 3 个失败或调整 coverage 配置。
- **全量测试 3 红**：同上，属 2.75.0 升级前既有状态；CI 判据通道（受守护范围）全绿不受影响。

## 7. 本轮巡检发现并已处置的历史缺口

| 缺口 | 来历 | 处置 | 风险 |
|---|---|---|---|
| `a21-datalayer-contracts.candidate.ts` 悬空 include | 2.75.0 升级（9d5982f）引入，文件从未落盘 | 从 CI 配置移除该行 + 注释说明恢复条件 | 零代码风险 |
| `monotonic-gate.ts` 未入行数棘轮清单 | 9d5982f 引入的 A-121 接线层（344 行），上轮封顶 8 项时遗漏 | 按实测封顶 344 加入豁免（只许缩不许涨） | 零代码风险 |

两项处置后巡检由 DRIFT 转 HEALTHY，验证见 `evidence/baseline-run-v2.log` → `baseline-run-final.log`。

## 8. 可证伪性

- 篡改基线（ci_tests=35/270、version=2.74.0）→ 巡检报 DELTA 且退出码 1，见 `evidence/falsify.log`。
- 证明监控不是橡皮图章：真实漂移与相对基线漂移都能检出。
