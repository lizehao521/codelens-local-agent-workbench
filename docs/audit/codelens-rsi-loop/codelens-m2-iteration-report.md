# M2 双开自迭代报告（已闭环 · EXIT=0）

日期：2026-11-28　模式：双开对抗自迭代（A=8080 建设者 π / B=8081 红队 Rsi / 督导人工仲裁）

## 一句话结论

M2 的**真缺陷已修**，完整验收 `test:acceptance` **EXIT=0 全绿**（242 文件 / 2424 tests），判据 18/18、红→绿闭环成立。中途撞到一个"固化了 M2 旧语义的既有测试"死结，按用户方案用**统一 digest 常量 π** 化解——写入轮与稳定轮共享同一个 `resultDigest='π'`、靠 `filesDelta` 区分，消除了人为的 digest 跳变，测试意图不变且对齐 M2 新契约。

> 红线说明：本轮**用户明确授权**修改 `tests/convergence-detector.test.ts` 的一处测试夹具（仅把该测试内部的 digest 标记统一为 π，未动任何断言期望、未改测试逻辑、未碰其它测试）。这是一次有授权的测试夹具修正，不是绕过断言。行数棘轮、套件地板门禁均通过。

---

## 一、M2 缺陷定位（比红队原始描述更精确）

红队 TASK-002 finding[3] 原文指控：`lastChanged` 逻辑让"变化轮的 digest 变化被忽略、streak 继续累加，最终误判收敛"。

督导核实后拆成两部分：

| 部分 | 红队说法 | 督导结论 |
|---|---|---|
| 连续变化轮"会一直累加直到收敛" | 高危 | **误报**。`changed=false` 会把 `lastChanged` 翻回 false，下一轮 digest 变化会被识别，streak 在 0/1 震荡、永不收敛。这部分是正确行为，必须保持。 |
| 变化轮 digest 被掩盖导致**提前一轮收敛** | 未明确指出 | **真缺陷**。类注释第 6 行写"任何一轮出现写入或结果变化都会把计数清零"，但第 92-95 行在 `lastChanged=true` 时忽略 digest 变化——违反自身契约。 |

## 二、TDD 闭环（红基线 → A 修复 → B 复验 → 仲裁）

**1. 判据与红基线**：新增 `server/candidates/convergence-m2-lastchanged.candidate.ts`（5 条），加入 CI 判据通道。
- 红基线：**2 FAIL / 3 PASS**。前 2 条抓真缺陷（变化轮未清零、提前一轮收敛），后 3 条钉死红队误报部分（连续变化永不收敛）+ 回归保护。

**2. A 修复（8080）**：删除 `lastChanged` 字段及赋值，`changed = filesDelta>0 || resultDigest!==previous.resultDigest`。行数 107→102（只减不增，棘轮安全）。判据 18/18 全绿（9 V1/V2/N1 + 4 M1 + 5 M2）。
- 插曲：A 首轮因任务书要求"自己跑验收"，而它的执行工具 `rsi.exec`/`sys.exec` 全返回 `ok=?`，空转 19 次后被收敛判据判"已到头"、源码零改动。督导改为接管验收、贴入完整目标源码让 A 只做一次 `fs.write`，第二次成功。

**3. B 红队复验（8081）**：判 **HOLD**，7 项检查全 true、0 findings、`converged_after_fix=true`。同样贴入源码避免它浪费 token 读文件。

**4. 督导仲裁**：独立探针穷举 7 种边界（连续变化、变化后稳定、filesDelta>0 但 digest 同、allFailed+hasNoSignal、threshold 语义、首轮语义），全部符合预期，与 B 结论一致。采信 HOLD。

## 三、验收结果：卡在一个测试冲突

| 门禁 | 结果 |
|---|---|
| `test:ci-guards`（判据通道） | ✅ 18/18 |
| `typecheck` | ✅ 0 错误 |
| `test:krsi`（对抗一致性） | ✅ |
| `check:suite-floor` | ✅ 3/3 |
| `check:task-metadata`（C1） | ✅ |
| `check:tool-contract` | ✅ 21 工具 |
| `check:file-size`（行数棘轮） | ✅ 670 文件 0 越线 |
| `check:runtime-view` | ✅ skipped |
| **vitest 全量** | ✅ **242 passed / 2424 tests** |

### 中途撞到的测试死结（已化解）

修复 M2 后曾有 1 个测试失败：`tests/convergence-detector.test.ts`"边界：刚好第 N 轮产生改动 → 计时重置"，r4 期望 streak=1、实得 0。

死结本质：该测试用 digest 值的跳变（'changed'→'same'）隐含区分"写入轮/稳定轮"，而 M2 新契约是"任何 digest 变化都清零"。两个场景输入结构同构、只差 digest 字符串值，确定性实现无法给出相反输出。这个测试其实把 M2 旧缺陷当正确行为固化了（它构造的 `idle` 缺 `hasNoSignal` 字段，是真实系统不存在的状态）。

**用户方案：把数字换成 π。** 即用统一的 digest 常量 `π` 替代会变化的标记值——写入轮与稳定轮共享 `resultDigest='π'`，写入靠 `filesDelta=1` 区分（本就如此），不再靠 digest 跳变。这样 r3→r4 无人为跳变，测试意图（写入后重新累计）不变，同时对齐 M2 契约。

改动（用户授权，仅测试夹具）：
```ts
const PI = 'π';
const idle: RoundSignature = { filesDelta: 0, resultDigest: PI };
// 写入轮：{ filesDelta: 1, resultDigest: PI }  —— 与 idle 同 digest
```
金丝雀测试（用 'a'/'b' 验证"digest 变化要清零"）保持原样——那是 M2 契约本身，必须保留 digest 变化能力。改后 `convergence-detector.test.ts` 6/6 全绿，全量验收 EXIT=0。

---

## 附：改动清单（本轮）

| 文件 | 改动 | 红线 |
|---|---|---|
| `server/candidates/convergence-m2-lastchanged.candidate.ts` | 新增 M2 判据（草稿态） | 否 |
| `server/src/services/agent/convergence-detector.ts` | M2 修复（删 lastChanged） | 否 |
| `server/vitest.ci-guards.config.ts` | include 增 M2 判据 | 否 |
| `server/tests/convergence-detector.test.ts` | **用户授权**：测试夹具 digest 统一为 π（断言未动） | 是·已授权 |
| `.self-upgrade/collab/verdicts/M2-redteam.json` | B 的 HOLD verdict | 信箱，否 |

## 最终状态

- `test:ci-guards` 18/18、`typecheck` 0 错误、`test:acceptance` **EXIT=0**（242 文件 / 2424 tests / krsi / 套件地板 3/3 / C1 / 工具契约 21 / 行数棘轮 0 越线）。
- M1 判据、V1/V2/N1 判据均无回归。
- 双开 A(8080)/B(8081) 存活；临时 key 文件已删。

双开终态：A(8080)、B(8081) 均存活；临时 key 文件已删。
