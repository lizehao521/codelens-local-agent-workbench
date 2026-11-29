# A-7 轮裁决报告 · 存量授权事项清账

**日期**：2026-11-29
**触发**：用户授权「需要我授权的，交给 codelens 解决，继续推进」
**范围**：D-02（key 轮换）、D-03（判据 promote）、D-10（审批后叠加 AI 不可逆复核）
**模式**：A/B 双开零工具派单（toolCalls=0），督导写真探针实证 + 追调用方裁决

---

## 总览

| 编号 | 事项 | A 裁决 | B 裁决 | 督导终裁 | 代码改动 |
|---|---|---|---|---|---|
| D-02 | key 轮换/泄露面 | need_fix=false (high) | — | **采纳**：零真 key 落盘，mask 机制覆盖全，无代码缺口 | 无 |
| D-03 | 判据 promote 到 CI | promote 11 / 排除 3 (medium) | 全 promote 14 (high) | **采纳 B**：14 条全 promote，驳回 A 的 3 条误排除 | CI 判据通道 include +14 |
| D-10 | 审批后叠加 AI 复核 | — | add_review=false (high) | **采纳**：维持现状，审批前已有复核闸，叠加致权威倒置 | 无 |

---

## D-02 · key 轮换/泄露面 — 无代码缺口 ✅

**督导实证（不采信自报）**：
- 精确扫描（正则 `nvapi-` 后跟字母数字计数）：仓库工作区 `agent-decisions/DECISION-LOG.md`、`docs/decisions/DECISION-LOG.md`、`.self-upgrade/ledger.jsonl`、git 历史 `d0b349a` 中所有命中**后面字符数均为 0**——全是 `nvapi-…` 省略号占位符，**零真 key 落盘**。
- 代码层防护：`openai-compatible.adapter.ts` 已有 `maskKey`（出站错误/日志脱敏）、`MASKED_KEYS` 全局集合、`upstreamHost`（只取 host 不带 query/key）、`apiKeyPool` 轮转（仅兜底池，BYOK 用户 key 不被替换）。

**A 裁决**（confidence=high）：`need_fix=false`，唯一残留风险是用户侧 NVIDIA 账户 key 材料轮换，属运维动作非代码缺口。

**督导终裁**：采纳。真正"轮换 key 材料"需用户在 NVIDIA 账户操作，codelens/助手无法代劳——如实记录，**不属于代码缺陷**。此项从"待用户决定"结案为"代码层无缺口，运维动作待用户自决"。

---

## D-03 · 判据 promote 到 CI — 14 条全 promote ✅

**督导实证（promote 前提）**：
- 14 个 A 系列判据在修复后代码上实测全绿：**67 tests / 15 files（含 1 个通配误入的既有判据）/ EXIT=0**。
- 逐条审阅断言：每条都是「bug 断言 + 回归保护」成对结构，纯函数/单元级无网络依赖，无 flaky 迹象。

**A/B 分歧**：
- A（medium）：promote 11 条，排除 `a35-agentloop-created-files`、`a43-deep-judge-baseurl`、`a43-recovery-scan`，理由"命名/语义像观察/一次性诊断"。
- B（high）：14 条全 promote，`objections=[]`，理由"确定性静态检查、无时序/环境耦合、语义互补"。

**督导终裁**：**采纳 B，驳回 A 的 3 条误排除**。A 的理由只看文件名臆测，未追调用方历史——这三条恰恰都是修过真 bug 的回归防线：
- `a35-agentloop-created-files`：修 A-3.5 `selectCreatedFiles` 只认 `create` 漏 `overwrite/append` 的真 bug，含 5 条回归保护；
- `a43-deep-judge-baseurl`：修 A-4.3 `ALLOW_CLIENT_KEY=0` 顶层 baseUrl 绕过（SSRF/key 泄露）真 bug；
- `a43-recovery-scan`：修 A-4.3 recover 只扫最近 500 条致老会话不可恢复真 bug。

**执行**：只往 `vitest.ci-guards.config.ts` 的 include 加 14 条判据入口 + 注释，**不改判据内容、不改阈值、不碰 tests/ 红线**。
**验证**：promote 后 CI 判据通道 **21 文件 / 100 tests 全绿（EXIT=0）**（原 7 文件 33 tests + 新 14 文件 67 tests）。

---

## D-10 · 审批后叠加 AI 不可逆复核 — 维持现状 ⬜

**督导实证（追调用方）**：
- `executor.service.ts` 的 `reviewIrreversible` 闸位于**审批分叉之前**，仅在 `effect && !effect.reversible`（不可逆写）时触发；复核若认定影响面被低估则要求重新确认。
- 人类审批成功后（`successor.id === toolCall.id`）直接 `return this.runAndRecord(...)`，跳过下游复核闸——这是真实设计分叉。
- 关键事实：`runAndRecord` 函数体（479-530 行）**从未读取 `effect` 参数**——A 报的"传 undefined/effect 无行为差"属实。

**B 裁决**（confidence=high）：`add_review=false`。理由：
1. **安全**：人类审批是最终授权，审批后再叠加 AI 否决造成权威倒置；现有架构已在审批前对不可逆写做 AI 复核（风险升级→重新确认），事后复核无增量安全价值。
2. **成本**：新增一次上游 LLM 调用与延迟；`effect` 参数从未读取说明该路径本不应携带 effect。
3. **语义**：「人类已知不可逆仍批准」优于「AI 事后否决」；现有设计是「AI 先行复核→风险升级→人类再确认」，授权链清晰。
4. **一致性**：executor 已在审批前内置复核闸；call-resolver 审批通过路径直接 runGateway 一致性更强。

**督导终裁**：采纳。无实证危害且属架构设计选择，叠加会扩大改动面并引入权威倒置——参照 A-3.2 C-1 教训，**维持现状，不作 bug 修复**。此项结案为"设计确认：人类审批优先，不在审批后叠加 AI 复核"。

---

## 红线核对

- `tests/` 红线：**零改动**
- 账本 `.self-upgrade/ledger.jsonl`：**零改动**（明文 key 命中是省略号占位，未触碰）
- `tasks.json`：零改动
- CI 判据尺子/阈值：零改动（仅 `vitest.ci-guards.config.ts` 的 include 列表 +14 条入口）
- 判据文件内容：零改动（14 条全部原样）

## 验收

- 全量 vitest：242 文件 / 2424 passed（1 skipped），EXIT=0
- CI 判据通道：21 文件 / 100 tests，EXIT=0（原 7 文件 33 tests + 新 14 文件 67 tests）
- 行数棘轮：670 文件 0 越线
- typecheck：通过
- 提交推送：见 `codelens-audit-master-report.md` A-7 行
