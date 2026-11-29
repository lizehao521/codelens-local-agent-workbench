# A-1 轮 · 双开审计 + 督导独立复验裁决

> 代号 A-1。流程：从零选域 → A/B 双开审计 → A 修复 → B 复验 → **督导独立探针复验裁决** → 全量验收 → 报告。
> 本轮督导角色：记录者 + 裁判（写真探针，不采信 A/B 自报）。

## 一、选域与督导基线

| 实例 | 目标文件 | 行数 | 选域理由 | 督导初判 |
|---|---|---|---|---|
| A（建设者，8080，key-A/kR） | `services/agent/react-parser.ts` | 265 | 直面 LLM 不可信文本的四级降级解析器，从未审计 | L1「一块坏则整轮 invalid」fail-closed；L3 只取首个 tool + 相邻 arguments，多工具会丢（待判设计权衡） |
| B（红队，8081，key-B/Odlf） | `services/tools/effect-preview.ts` | 250 | 审批后果预览，可逆性判定误导面，从未审计 | replace 首匹配+唯一检查（同 D1-B-08 模式）；rename recoverable 只算源路径未计 newPath（待判） |

## 二、派单流水

| # | 实例 | 任务书 | 目标 | 结论 | 工具调用 | 状态 |
|---|---|---|---|---|---|---|
| 1 | A | `audit-a1-A-reactparser.md` | react-parser.ts | kR key 撞 429，无产出 | 2 | 基础设施失败 |
| 2 | B | `audit-a1-B-effectpreview.md` | effect-preview.ts | **5 条 finding**（2 high/2 medium/1 low） | 4 | ✅ |
| 3 | A | `audit-a1-A-reactparser.md`（借 Odlf key） | react-parser.ts | 思维流过长未出结论 JSON，但暴露 L3 嵌套 arguments BUG 线索 | 5 | 部分 |
| 4 | 督导 | 探针 `probe-a1b` ×2 + `probe-a1a` ×3 | — | 坐实 3 真问题，驳回其余 | — | ✅ |
| 5 | A | `fix-a1-A.md`（借 Odlf key） | 3 处修复 | 37 次调用/13 审批，L3 修复引入严重回归（所有 L3 返回 none） | 37 | ❌ 回归 |
| 6 | 督导 | 判据复验 + probe-a1a4 | — | B-1/B-3 修对；L3 全场景 none，裁定回丢 | — | ✅ |
| 7 | A | `fix-a1-A-l3-retry.md`（借 Odlf key） | 仅重修 L3 | 上游 60s 超时，toolCalls=0，代码未改 | 0 | 基础设施失败 |
| 8 | 督导 | 兜底落地 L3（临时替换 4/4 验证→正式替换） | 仅 react-parser.ts L3 | 补丁 4/4 绿、现有 13/13 绿，312→286 行 | - | ✅ A 三次失败后裁判介入 |
| 9 | B | `reverify-a1-B.md`（借 kR key） | 终审复验 3 处 | 撞上游 UPSTREAM_ERROR，无产出 | 4 | 基础设施失败 |
| 10 | 督导 | 全量验收（独立门禁） | — | **EXIT=2**，捕获 A 首轮修复残留：`effect-preview.ts:230` TS2322（`items` 缺类型标注，`kind` 推断成 string）→ 督导加 `EffectItem[]` 标注修复，typecheck 转绿 | — | ✅ 判据运行时绿但 typecheck 挂 |
| 11 | 督导 | 验收重跑 + B 复验重派（Odlf key） | — | 运行中 | - | 运行中 |

## 三、督导独立复验裁决

裁判写真探针（直接 import 函数 + 真实沙箱目录），不采信 A/B 自报。

### B 的 5 条原始 finding 裁决

| id | B 自报 | 探针实测 | 裁决 |
|---|---|---|---|
| A1-B-1 | rename 覆盖目标 recoverable 误导（high/security） | 目标在工作区外覆盖时 `recoverable=true`、`recoveryNote=null`，而 checkpoint 快照只落工作区内 → 确为展示误导。但 `reversible`/审批强度由 verdict 决定，非安全绕过 | **采纳，降级 quality/medium** |
| A1-B-2 | overwrite 工作区外 reversible≠recoverable（high） | 两字段语义不同：`reversible`=操作可逆性（审批消费），`recoverable`=有无撤销入口（仅前端展示）。非自相矛盾 | **驳回**（语义误读） |
| A1-B-3 | sys.exec itemCount=1 但 items.length=2（medium/quality） | 探针确认 `itemCount=1`/`items.length=2` | **采纳，quality/low** |
| A1-B-4 | create/append/rename 的 recoverable 不该要求 checkpoint（medium） | 字段注释明确定义 recoverable=「是否已有可用撤销入口（写前快照）」，无快照则 false 符合定义 | **驳回**（混淆理论可逆与系统撤销入口） |
| A1-B-5 | rename/purge 无 diff（low） | 探针确认 diff=[]，但注释明确「预览失败不能阻断审批」，设计允许降级 | **驳回**（非 BUG） |

### A 侧（思维流暴露 + 督导探针坐实）

| id | 来源 | 探针实测 | 裁决 |
|---|---|---|---|
| A1-A | A 思维流暴露线索，督导构造纯 L3 场景坐实 | `"tool":"bar","data":{"arguments":{"nested":true}}` → args=`{"nested":true}`（顶层无 arguments 却取到嵌套参数），而顶层正常 args 场景不受影响 | **采纳，correctness/security** |
| A1-A-多工具 | A 提及 L3 只取首个 tool | 探针确认，但 L1 正确处理多工具，L3 是降级路径的设计限制 | **驳回**（设计权衡） |

### 采纳修复 3 条
A1-A（L3 嵌套 arguments 错位）、A1-B-1（rename 目标覆盖可恢复误导）、A1-B-3（sys.exec 计数不准）。
红基线判据 `candidates/a1-parser-and-preview.candidate.ts`：4 项中 **3 FAIL + 1 回归保护绿**，坐实缺口真实。

## 四、闭环结论

- **采纳修复 3 条**，红基线判据 4/4 绿、现有 react-parser 测试 13/13 绿。
- **B 红队终审 HOLD，零 finding**（`reverify-a1-B-odlf.log`，27 次调用）：L3 深度扫描正确处理嵌套对象/转义引号/字符串，无绕过；rename recoverable 正确要求源/目标均在沙箱内；sys.exec itemCount 自洽。
- **全量验收 EXIT=0**：242 文件全绿、套件地板 3/3、行数棘轮 670 文件 0 越线。
- **红线核对**：本轮仅改 2 个源码文件（react-parser.ts、effect-preview.ts）+ 1 条新判据（a1-parser-and-preview.candidate.ts），`tests/` 零改动。

## 五、基础设施与流程事件（如实记录）

- A 的 kR key 撞 429（两次审计起手），借 Odlf key 完成审计与首轮修复。
- A 首轮修复 L3 引入严重回归（所有 L3 场景返回 none），回丢重修；重修轮撞上游 60s 超时未改代码；A 在 L3 单个函数上累计 3 次失败（思维流吃输出/回归/超时）后，**督导裁判兜底落地**——补丁经"临时替换 4/4 验证 → 正式替换"两步，确保无误。
- A 首轮修复还引入 TS 类型残留（effect-preview.ts items 缺 `EffectItem[]` 标注，kind 推断成 string），判据运行时绿但**督导独立验收 typecheck 捕获 EXIT=2**，督导加类型标注修复后验收转绿。这正是裁判独立门禁的价值。
- B 首轮复验撞上游 UPSTREAM_ERROR，借 Odlf key 重派成功。

## 六、待用户决定

新判据 `candidates/a1-parser-and-preview.candidate.ts`（4 条）暂留 `candidates/`，未进 CI 通道——按惯例新判据需单独授权。要 promote 说一声，改 1 行 include 即可。
