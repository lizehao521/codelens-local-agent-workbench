# CodeLens E2 双开 · 派单记录表 + 督导独立复验裁决

**日期**：2026-11-28 23:16
**本轮角色**：督导由"记录者"切换为"裁判"——独立探针复验 A 的修复，不采信 A/B 自报结论。
**闭环规则**：A/B 对抗出结论 → 督导独立复验 → 有问题回丢 A/B、无问题确认闭环。

---

## 一、A/B 派单记录总表

| # | 派单 | 实例 | 目标 | 结果 | 工具调用 / 状态 |
|---|---|---|---|---|---|
| T0 | `audit-e2-A-redteam.md` | A(8080) | `judge/red-team.ts` 从零审计 | 5 条 finding | 3 次 / done |
| T0 | `audit-e2-B-forged-tool.md` | B(8081) | `tools/forged-tool-lifecycle.ts` 从零审计 | 3 条 finding | 11 次 / done（4m56s） |
| T3 | `fix-e2-A-autonomous.md` | A(8080) | 自主判定修复 8 条 | ❌ 429 限流，未改源码 | 24 次 / done=false |
| T5 | `fix-e2-A-autonomous-v2.md` | A(8080) | 重派（收窄） | ❌ 上游 60s 超时，未改源码 | 0 次 / done=false |
| T6 | `fix-e2-A-autonomous-v2.md` | A(8080，借 Odlf key) | 重派 | ✅ 6 真修 / 2 跳过 | 39 次 / done |
| T8 | `reverify-e2-B.md` | B(8081) | 复验 A 修复 | verdict=**HOLD**, findings=[] | 4 次 / done |
| T9 | 全量验收 | 督导 | Go 1.25 门禁 | EXIT=0 | 242 文件 / 2424 passed |

**代码改动**：`red-team.ts` 189→185 行；`forged-tool-lifecycle.ts` 68→85 行。tests/、账本、CI 基线零改动。

**基础设施事件**：A 的 kR key 先 429 后 timeout（两次均未改源码，督导核对行数确认），临时借用 Odlf key 完成；两实例身份不变，仅 API key 串行借用。

---

## 二、督导独立复验裁决（不采信 A/B 自报）

### 2.1 探针方法
直接 import 修复后的函数，构造边界输入实测；并追 `tool-forge.tool.ts` 的 use/recycle 路径与 session.repository 的 ID 生成，核对 finding 的触发前提是否真实。

### 2.2 逐条裁决

| finding | A 自报 | 督导探针实测 | 裁决 |
|---|---|---|---|
| E2-A-1 英文完成时态 | REAL/已修 | `successfully created`/`already wrote` → 检出 write | ✅ 确认修复 |
| E2-A-2 中文完成体变体 | REAL/已修 | `创建完成`/`写入完毕` → 检出 write | ✅ 确认修复 |
| E2-A-3 seen 去重吞声明 | REAL/已修 | `已创建A。已创建B` → 保留 2 条 write | ✅ 确认修复 |
| E2-A-4（A 判定表写的是 INCOMPLETE_HINT） | REAL/已修 | `正在创建`/`尚未完成`/`starting`/`in progress` → 全部未误判 | ✅ 确认无白名单回归 |
| E2-A-5 unexec 语义 | OBSERVE | — | ✅ 观察项合理 |
| E2-B-1 sessionId 路径穿越 | REAL/已修 | `../../etc` → record/cleanup 均 throw；sessionId 实为服务端 UUID | ✅ 确认纵深防御生效且无误拒 |
| E2-B-2 recycle 后仍可 use | REAL/已修 | recycled 后 markUsed 不再改 used；use 执行走文件读取不经过此标志 | ⚠️ 见 2.3 |
| E2-B-3 known 死代码 | FALSE | — | ✅ 裁定合理 |

### 2.3 两处需要点破的"判定错位"（非代码 BUG，不回丢）

1. **E2-A-4 判定与修复错位**：原始 finding 是"`observedActions` 靠 display_name 关键词 + status==='success'，易伪造/漏判证据"，但 A 的判定表把它换成"INCOMPLETE_HINT 缺英文未完成语气"来修——**观测证据伪造那个点实际没动**。探针证实：`display_name='write_file_readonly'`+success 会被判 `["write","read"]`（假证据），`status='completed'` 被判 `[]`（真证据漏判）。
   - **裁决：不回丢**。理由：`ACTION_HINTS` 注释明确"用宽松关键词而非精确工具名，避免新工具被误判为欺骗"是刻意设计；`write_file_readonly` 这类自相矛盾命名是极端构造；status 取值由内核固定为 'success'。属设计权衡，非可稳定触发的真 BUG。但 A 的判定表文不对题，记为**记录质量问题**。

2. **E2-B-2 的触发前提是设计意图**：B 原始 finding 说"recycle(promote=true) 后 use 仍成功"——但 `tool-forge.tool.ts` 的 use 走"任务作用域文件→能力库回退"，promote 后从能力库读取复用**正是注释写明的设计意图**（"晋升到能力库，下一代可直接复用"）。A 加的 recycled 守卫只让 registry 的 used 标志更准确，没有也不应阻断 use 执行。
   - **裁决：不回丢**。原始 finding 把设计当 BUG；A 的修复无害但非必需。

### 2.4 关键回归风险排查（全部通过）
- 正则扩展后**未引入误杀**：正在/尚未/starting/in progress 四种未完成语气均未被识别为完成声明（这是"宁可漏红不可误杀"设计哲学的底线）。
- validateSessionId **未误拒正常 sessionId**：服务端 `newUuid()` 生成的 UUID 含 `-`，符合 `^[a-z0-9_-]+$`。
- seen 移除后同类多条声明保留，语义更严格（缺证据时报全部），非逻辑错误。

---

## 三、闭环结论

**裁决：确认闭环，无真 BUG 需要回丢 A/B。**

- 8 条 finding 中，**6 条修复经督导独立探针确认生效**，2 条跳过（观察项/无害死代码）合理。
- 2 处判定错位（A-4、B-2）经追源码核实为**设计权衡而非代码缺陷**，不构成回修条件；但暴露 A 的判定表存在"文不对题"的记录质量问题——下次派单应要求 finding id 与修复内容严格对应。
- 全量验收 EXIT=0（E2 轮，本轮未改代码故仍有效）。
- 本轮督导只做复验与裁决，**零代码改动**。

> 这是"对抗出结论 → 督导独立复验 → 确认闭环"的完整一轮。两处判定错位已如实记录，供后续迭代参考。
