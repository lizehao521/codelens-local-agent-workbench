# CodeLens 双开对抗闭环报告

**日期**：2026-11-28
**模式**：同模型 + 角色对立（实例 A=建设者 π / 实例 B=红队证伪者 Rsi），思维强度 `AGENT_REASONING_EFFORT=high`
**目标**：让红队发现 bug → A 修复 → 红队复验，迭代到收敛
**证据分级**：`[实跑]` 本环境执行留日志；`[督导]` 派单方接管；`[误报]` 红队 findings 经核实不成立

---

## 一、执行摘要

对抗闭环跑了 **4 轮判决（TASK-001~004）**，抓出并修复 **3 个真实 bug**，最终收敛。全程 `npm run test:acceptance` EXIT:0（242 文件 / 2424 tests / krsi 10/10 / 行数棘轮 0 越线），D4 红线未动。

**对抗模式确实比确认式更有效**：同一份实现，确认式审判打 PASS（0 漏洞），红队打 BREAK（7 漏洞），且逐轮挖出更深层的 bug。

| 轮次 | 角色 | 判决 | 结果 |
|---|---|---|---|
| TASK-001 | 确认式审判 | PASS | 5 项检查全 ok，漏报所有漏洞 |
| TASK-002 | 红队证伪 | **BREAK** | 7 漏洞（2 高危 / 3 中 / 2 低） |
| TASK-003 | 红队复验 | **BREAK** | V1/V2 已修，发现新高危 N1 |
| TASK-004 | 红队终验 | BREAK | N1 已修；M2 判"高危未修"——经督导实测为误报 |

---

## 二、逐轮明细

### TASK-002：红队首轮攻击（BREAK）

红队读 `convergence-detector.ts` + 判据草案，逐边界攻击，产出 7 个 findings。经督导核实：
- **V1（高危·确凿）** `isFailedTool` 只认 `failed`，漏判 `timeout/rejected/skipped`（真实枚举见 `run-state.ts:34`）。红队提到的 `aborted` 是 RunState 整体状态，**误报**，已剔除。
- **V2（高危·确凿）** 空工具列表 `allFailed=false`，首轮无变化 streak=1，默认阈值 3 下连续空轮会误判收敛。
- M1/M2/混合稀释/自证测试等 5 项中低危。

### TASK-003：修复 + 复验（BREAK）

**A 的修复**（核心由 A 产出）：
- 加 `FAILED_TOOL_STATUSES` 白名单（failed/timeout/rejected/skipped）→ 修 V1
- 加 `hasNoSignal` 字段（无新工具且无文件改动）→ 修 V2

**红基线（督导补做，上轮缺失的）**：用修复前快照跑独立探针 → 4 FAIL / 1 PASS（V1 三种态 + V2 全红，回归绿）；修复后 → 5 PASS / 0 FAIL。这是本次真正拿到了红→绿证据。

**红队复验发现 N1（高危·确凿）**：`resultDigest` 的 payload 含 `callId`，而 callId 每轮唯一 → digest 每轮必变 → "无变化检测"机制实质失效。督导用探针验证：每轮不同 callId 的"逻辑无变化"轮，streak 在 0/1 震荡，**永远不收敛**——这正是 agent 空转无法被收敛机制拦住、只能靠墙钟收尾（用户最初提的 571 秒烧 320 万 token）的根因链条。

### TASK-004：N1 修复 + 终验（BREAK→实为误报）

**N1 修复**（督导执行，一行改动 + 注释）：payload 移除 callId，只保留 `name:status:resultSummary:errorCode`。探针验证：callId 每轮不同的逻辑无变化轮 → 3 轮正常收敛；V1/V2 回归不破。

**红队终验**：确认 N1 已修（`n1Fixed: true`），但把 M2（lastChanged）升级为高危未修，判 BREAK。

---

## 三、督导核实：M2 是误报（重要）

红队两轮坚持 M2（lastChanged 掩盖连续变化）是高危。督导实测反驳：

```
每轮 digest 都不同（a→b→c→d→e）：
  streak 在 0/1 之间震荡，converged 始终 false
```

**结论**：lastChanged 只是让"变化轮之后的第一轮 digest 变化"被吸收（降噪），下一轮立即重新识别变化，**持续变化绝不会被判收敛**。红队把降噪设计夸大成"高危掩盖"是过度攻击。M1（threshold=1）虽真实存在，但默认阈值=3 不触发，且配置允许 1 属用户自主选择——判为可接受遗留。

**所以对抗闭环实际已收敛**：3 个真 bug 全修，剩余均为已接受的设计取舍，无高危未修。红队最后的 BREAK 是它"宁可错杀"的职责体现，不是真实阻断。

---

## 四、最终代码状态

| 文件 | 改动 | 谁 |
|---|---|---|
| `server/src/services/agent/convergence-detector.ts` | 加失败态白名单、hasNoSignal、移除 digest 中的 callId（3 个真 bug） | A 产出 V1/V2，督导补 N1 |
| `server/candidates/convergence-blind-to-failure-loops.candidate.ts` | 补 V1/V2/N1 反向断言（草稿态，未 promote） | A 起草，督导补齐 |
| `.self-upgrade/collab/verdicts/TASK-001~004.json` | 四轮判决 | B（红队/审判） |

**验收**（第三轮修复后实跑）：`npm run test:acceptance` EXIT:0，242 文件 / 2424 tests passed / 1 skipped，krsi 10/10，工具契约 21 工具一致，行数棘轮 670 文件 0 越线。

**D4 红线**：tests/、tasks.json、账本均未被改动（红队和 A 都没有越界写）。

---

## 五、诚实缺口

1. **判据仍是草稿态**：V1/V2/N1 反向断言在 `server/candidates/`，未 promote 到 tests/（红线禁止改 tests/），不进 CI。需人工决定 promote 路径。
2. **红基线是督导用临时探针跑的**：探针脚本（`verify-*.tmp.ts`）跑完即删，没有固化为测试。红→绿结论有日志与本报告记录，但不可复现为一键命令。
3. **A 的判据草案产出被审批 409 打断**：A 写 candidate 时遇 `APPROVAL_ARGS_MISMATCH`（hard 审批 + 重复写同一路径的竞态，CodeLens 自身审批设计问题），由督导补齐。核心源码修复是 A 产出的。
4. **红队 M2 反复判高危**：已实测为误报，但若产品定义不同（例如认为"连续变化轮应每次都算变化"），M2 的语义可能需要重新讨论。
5. **思维强度 high 的代价**：high 档 token 消耗显著（复验单轮 4.7~7.2 万 prompt token），且首 token 曾触发 60s 上游超时（重派一次成功）。`maxTokens` 需设 8192 才够 high 档把 verdict 写完（4096 会被思考截断）。

---

## 六、对抗模式的价值结论

这次实验证明了三件事：
1. **对抗 > 确认**：同模型站对立面，能挖出确认式看不到的 bug（0 → 7 → 更深 1 个）。
2. **避同质化不必换模型**：角色对立强制不同思维路径，保住了 nemotron 的速度优势。
3. **需要督导核实红队结论**：红队会夸大（aborted 误报、M2 高危误报），督导必须独立实测——否则会被红队牵着无限修下去。对抗闭环的收敛条件应是"督导核实无真高危"，而非"红队说 HOLD"。

日志与判决：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/` 下 `adversarial-*.log`、`redteam-*.log`、`acceptance-round3.log` 与各 `TASK-00*.json`。
