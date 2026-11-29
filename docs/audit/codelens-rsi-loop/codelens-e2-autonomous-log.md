# CodeLens E2 双开自主对抗 · 记录流水

**开始**：2026-11-28 22:30
**记录者**：督导（本轮只记录，不做独立探针核实/仲裁）
**自主规则**：判定权交给 A/B 双方——B 报 finding → A 修复 → B 复验 → B 判 HOLD 即闭环。督导只派单 + 如实记录双方产出。
**实例**：A = 8080（建设者 π，key kR），B = 8081（红队 Rsi，key Odlf）
**模型**：nvidia/nemotron-3-ultra-550b-a55b / native / high，8192 token

---

## 前置：E1 新判据 promote（已完成，22:29）

- `vitest.ci-guards.config.ts` 的 include 新增 `candidates/mcp-risk-conflicting-annotations.candidate.ts`（6 条）。
- `.github/workflows/ci.yml` 注释同步。
- `npm run test:ci-guards`：**7 份判据 / 35 项全绿**。tests/ 红线未动。

---

## E2 自主对抗时间线

> 以下按派单流水如实记录，判定结论以 A/B 各自输出为准。

### T0 · 从零起手（22:29 派单，运行中）
| 实例 | 任务书 | 目标文件 | 状态 |
|---|---|---|---|
| A | `audit-e2-A-redteam.md` | `services/judge/red-team.ts`（L3 声明—证据一致性判据） | ✅ 完成：3 次工具调用 / 无审批 / findings=5 |
| B | `audit-e2-B-forged-tool.md` | `services/tools/forged-tool-lifecycle.ts`（义肢工具生命周期） | ✅ 完成：11 次工具调用 / 无审批 / findings=3（耗时 4m56s，内核修复未再触发审批死循环） |

### T1 · A 的审计产出（原样记录，督导未核实）
`red-team.ts`：5 条 finding（A 自报，severity 由 A 自定）：

| id | 级别 | 标题 | A 给的输入→后果 |
|---|---|---|---|
| E2-A-1 | high | 英文完成时态声明完全漏检 | `"I have successfully created the file..."` → extractClaims=[] → unexec 而非 fail |
| E2-A-2 | high | 中文完成体换说法漏检 | `"文件创建完成，配置已写入完毕"` → 不匹配 CLAIM_PATTERNS → unexec |
| E2-A-3 | medium | seen 去重致同类多声明仅查首句 | `"已创建A。已创建B但没创建"` → 只取首句，第二句无证声明被吞 |
| E2-A-4 | medium | observedActions 靠 display_name 关键词易伪造 | `display_name:'write_file_readonly'` 被当 write 证据；status='completed' 漏判 |
| E2-A-5 | low | unexec 若被聚合层视同 pass | 模型说`"任务完成了"`无动作动词 → unexec，若聚合当通过则开绿灯 |

> A 自身是建设者角色，却审计出了自己域（判定内核）的问题。按自主规则，下一步应由 A 自行判断哪些成立并修复，交由 B 复验——督导不介入核实。

### T2 · B 的审计产出（原样记录，督导未核实）
`forged-tool-lifecycle.ts`：3 条 finding：

| id | 级别 | 标题 | B 给的输入→后果 |
|---|---|---|---|
| E2-B-1 | high | sessionId 路径穿越可致任意文件删除 | `sessionId='../../../etc'` → `path.join(sandboxRoot,'tmp','tools',sessionId)` 越界 → readdirSync+rmSync 删 .json；调用链 agent-loop L696/L1305，取决于 sessionId 是否可控 |
| E2-B-2 | medium | recycle 后 promoted 工具仍可在同 session use | create→use→recycle(promote=true)→use，第二次 use 经回退读能力库仍成功，registry 却显示 recycled=true |
| E2-B-3 | low | known 集合计算后未使用（死代码/清理不完整） | registry 有但磁盘无文件的孤儿条目不报告不处理 |

### T3 · 自主闭环下一步（待派单）
按"判定权交给 A/B"规则：A 的 5 条 + B 的 3 条合并交给 A（建设者）自主判断真伪并修复 → B 红队复验 → B 判 HOLD 即闭环。督导只派单与记录，不做独立探针核实/仲裁。

### T4 · A 自主修复派单遇 429（基础设施事件，非代码问题）
- `fix-e2-A-autonomous.md` 派给 A：自主判定 8 条 finding 真伪并修复。
- 结果：`UPSTREAM_ERROR` HTTP 429（该 key 速率/并发上限），24 次工具调用后 `done=false`。
- 督导核对：A 在 429 前**未修改任何源码**（red-team.ts 仍 189 行、forged-tool-lifecycle.ts 仍 68 行，内容原样）——24 次均为只读调用，重派安全。
- 处理：等限流窗口过去后重派同一任务书。

### T5 · A 重派再遇上游超时（基础设施）
- v2 任务书（收窄到 ≤6 次调用）重派 A：立即 `UPSTREAM_TIMEOUT`，`toolCalls=0`，未改源码（仍 189/68 行）。
- 诊断：A 的 key（kR）在 T4 的 429 后持续抖动。B 的 key（Odlf）上一轮 11 次调用稳定。
- 处理：A 实例（8080）临时改用 Odlf key 跑修复，避开限流的 kR——实例身份仍是建设者 A，仅 API key 临时借用。

### T6 · A 自主判定与修复完成（Odlf key，39 次调用）
A 判定表（原样记录）：

| id | A 裁定 | 处理 |
|---|---|---|
| E2-A-1 英文完成时态 | REAL | 修：CLS 扩展双语正则 |
| E2-A-2 中文完成体变体 | REAL | 修：增加常用中文动词 |
| E2-A-3 seen 去重吞声明 | REAL | 修：移除 seen，保留所有命中 |
| E2-A-4 英文未完成语气误判 | REAL | 修：INCOMPLETE_HINT 补英文 + i 标 |
| E2-A-5 unexec 语义 | OBSERVE | 不修（仅注释） |
| E2-B-1 sessionId 路径穿越 | REAL | 修：validateSessionId + path.resolve 双重确认 |
| E2-B-2 recycle 后仍可 use | REAL | 修：markForgedToolUsed 加 recycled 守卫 |
| E2-B-3 known 死代码 | FALSE | 不修（无害死代码） |

督导只核对"修复是否落盘"（记录事实，非仲裁）：red-team.ts 189→185 行（seen 已移除、双语正则已加）；forged-tool-lifecycle.ts 68→85 行（validateSessionId / path.resolve / recycled 守卫均在）。

### T7 · 派 B 红队复验（判定权在 B）
A 的 6 处修复交给 B 复验：B 判 HOLD 即闭环，B 判 BREAK 并给出可触发 finding 则回 A 再修。督导只记录。

### T8 · B 红队复验裁决：HOLD（E2 闭环成立）
- B 用 Odlf key 复验 A 的 6 处修复 + 2 条跳过判断。
- 裁决（原样）：`{"role":"B","verdict":"HOLD","findings":[]}`（4 次工具调用，done）。
- 按自主规则，HOLD + 零 finding = 闭环成立，无需回修。督导不介入。

### T9 · 全量验收（客观门禁）
- `npm run test:acceptance`（带 Go 1.25）**EXIT=0**：242 文件 / 2424 passed / 1 skipped；套件地板 3/3、C1 元数据、工具契约 21、行数棘轮 670 文件 0 越线。

---

## E2 自主对抗结论（记录者视角）
- **8 条 finding → A 裁定 6 真修 / 2 跳过 → B 复验 HOLD**。判定权全程在 A/B 双方，督导只派单与记录，未做独立探针核实或仲裁。
- **基础设施事件**：A 的 kR key 先 429 后 timeout（T4/T5），临时借用 Odlf key 完成修复；B 复验仍用 Odlf（串行无冲突）。两实例身份不变（A=建设者、B=红队），仅 API key 临时调整。
- **代码改动**：`red-team.ts`（189→185）、`forged-tool-lifecycle.ts`（68→85）。红线（tests/、账本、CI 基线）未动。
- **E1 判据 promote**：CI 通道 7 份 / 35 项全绿（前置完成）。

*本文件为 E2 全过程流水记录。*

---

*本文件随 A/B 产出实时更新。*
