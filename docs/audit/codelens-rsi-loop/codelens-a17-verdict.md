# A-17 轮 · 新推理模型适配对抗裁决报告

> 时间：2026-12-03 15:05 GMT+8
> 分支：`rsi-pi-inkling-20261203`（基于 e261d97，main 未动，**本轮不推送**）
> 双开模型：`thinkingmachines/inkling-2-small`（NVIDIA NIM，首次启用）
> 模式：无限词元（maxTokens=65536，服务端 schema 硬顶；NIM 本体接受 131072）

---

## 一、模型验证（首次接入）

| 检查 | 结果 |
|---|---|
| NIM models API | 200，`thinkingmachines/inkling-2-small` 精确存在（owned_by=thinkingmachines） |
| 最小 chat | 200 / 1366ms，`reasoning_tokens=35`（completion 40）——确认推理模型 |
| native function calling | 200 / 628ms，tools schema 被接受，`reasoning_tokens=25` |
| max_tokens 上限探测 | 65536=200、131072=200（NIM 本体），但 codelens 服务端 schema 封顶 65536 |

**关键决策（按用户指令）**：输出词元不设上限 + 提示词内显式声明"无限词元模式、不得因预算提前收尾"。
- API 层：派单 maxTokens=65536（服务端允许的最大值，对 5 条 finding 的任务实质等于无限）
- 提示词层：任务书头部加入【词元预算声明】，告知 A/B 不受预算约束、完整输出

**效果实证**：A/B 双开均 `finishReason=stop`（零截断）、toolCalls=0，completion 分别 5017/6085——此前 8192 上限下 reasoning 烧光导致输出截断的问题未复现。

---

## 二、双开产出

| 实例 | 角色 | promptTokens | completionTokens | finish | finding 数 |
|---|---|---|---|---|---|
| A（:8080） | Rsi 实现者 | 1944 | 5017 | stop | 5 |
| B（:8081） | π 审判者 | 1871 | 6085 | stop | 5 |

两方 finding 高度收敛：A-F1=B-F1、A-F2≈B-F2、A-F4≈B-F5、A-F5≈B-F5。

---

## 三、督导写真仲裁（8/8 全绿）

写真探针 `a17-verdict-probe.mts` 逐条代入真实函数实跑：

| 断言 | 结果 |
|---|---|
| 空正文+length+无工具 => shouldRetryTruncated=true | PASS（写真确诊 A-F2/B-F2） |
| 空正文被落盘为 assistant(content='') | PASS（空锚点） |
| reasoningContent 原样写回落盘 | PASS（重发膨胀风险成立） |
| finishReason=stop => 不重试 | PASS（A-F1/B-F1 语义确认） |
| 全高消耗样本 + 阈值0.5 => open | PASS（A-F4 熔断成立） |
| 归一后 highVelocity=12000 => closed | PASS（证明是调用方阈值职责） |
| NaN 样本 fail-closed => open | PASS（内核防线有效） |
| usageRatio 取最大维度 | PASS（0.9167） |

---

## 四、裁决结论

### 真 bug（1，写真确诊）

**A-F2/B-F2 合并**：`output-continuation.ts` 的 `shouldRetryTruncated` 不检查正文是否为空。高 reasoning 占比模型（如 inkling-2-small）首轮把预算全烧在思维链、正文为空 + `finish_reason=length` 时，仍判需续写 → `persistContinuation` 落一条空正文 assistant + 续写指令 → 下一轮模型读到空锚点、再次从头烧 reasoning → 循环至 max 次，产出恒为空，且每轮都放大预算、白烧 token。

这正是切到高 reasoning 模型后暴露的新缺陷，与 A-16 修复的"半截正文截断"互补（A-16 覆盖正文非空，本条覆盖正文为空）。

### 设计确认 / 装配层职责（3）

- **A-F4/B-F5**：`velocityBreaker` 未对 reasoning 占比归一——samples/highVelocity 由调用方传入，写真证明调高 highVelocity 即闭合，属调用方阈值配置职责，非内核 bug。
- **A-F5/B-F5**：`usageRatio` 含 tokens/elapsedMs 高推理维度——依赖 cap 配置；若 cap 已按推理模型重设则不成立。
- **A-F3**：`reasoningContent` 原样写回落盘——落盘字段是设计选择；端点兼容性与 prompt 膨胀属装配层权衡。

### 驳回 / 证据不足（2）

- **A-F1/B-F1**：finish_reason 缺省 'stop'——仅流中断且末 chunk 无 finish_reason 时缺省，NIM 正常带该字段；P2 低概率边界，列观察。
- **A-F5（探测预算）**：probe 的 length 分支在 adapter:744 明确判 `failed/probe_truncated` 而非 `unsupported`，A 的"若判通过则误判不支持"假设不成立，驳回。

---

## 五、红线与状态

- 本轮**未改 src/tests/CI**，真 bug 的候选修复只放 `server/candidates/`，promote 需单独授权。
- 分支 `rsi-pi-inkling-20261203` 基于 e261d97，**本轮不推送**（用户指令）。
- 双实例 A/B 在 8080/8081 运行（带 zstd shim，因宿主 Node v22.13.1 环境漂移），shim 在 /tmp 不进仓库。
- 决策日志追加 D-48 于 `/workspace/codelens-decisions-log.md`。

## 六、待办（需授权）

真 bug A-F2/B-F2 的修复方向：`shouldRetryTruncated` 增加"空正文 + reasoning 占比过高"的分支——空正文时不走续写锚点，改为：① 直接放大预算重跑一次（不带续写指令，避免空锚点循环）；② 或对 reasoning-only 的 length 判定为"需更大容器"而非"续写"。写真判据可先入 candidates/。

---

## 七、A-17 修复 · RSI/π 双开复核（2026-12-03 18:52）

> 仓库分叉后按用户指令选 1：本地分支 rebase 到远端 main 6f2243c（无限词元 CAP=1,048,576），在其上重放 A-17 修复。判据 8/8 全绿、typecheck 0、行数 1550/1550。

**双开复核派单**（模型 thinkingmachines/inkling-2-small，maxTokens=65536，零工具、无限词元声明）：
- A（Rsi）：completion 4307，5 条 finding
- B（π）：completion 4517，5 条 finding

**追调用方写真（8/8 全绿）逐条裁决**：

| finding | 裁决 | 依据 |
|---|---|---|
| B-F2(P0) empty 分支 budgetAdaptCount 恒真无限重跑 | **驳回** | 计数在主循环 667 行 `budgetAdaptCount += 1` 递增，empty 分支返回 kind:'retry' 会走到，有 MAX 上限 |
| A-F1/B-F3(P1) 次数用尽时静默返回空正文 | **驳回** | 次数用尽诊断是公共分支（1140-1142 行，不嵌套在 empty if 内），empty && count>=MAX 时三元 false 跳过续写块后必落该诊断 |
| B-F1(P1)/A-F3(P2) 纯放大重跑输入相同、确定性重复截断至 MAX | **设计权衡/已知限制** | 成立但比旧行为好：不污染 message 历史、有上限、有诊断；根治需引入 reasoning 长度预估，超本轮范围 |
| A-F2/B-F4(P2) 判定过窄（reasoning 纯空白/finishReason 非 'length'） | **观察项** | NIM 实测返回标准 'length' 且 reasoning 非空；provider 差异，暂不扩大判定 |
| B-F5(P2) A-16 混合截断态（text 非空 + reasoning 被截断）丢推理上下文 | **观察项** | A-16 锚点只含 text 是既有设计，混合态属新边界，记录待评估 |

**复核结论**：A-17 修复经双开红队 + 督导写真，无新增真 bug，两条 P0/P1 担忧被追调用方驳回，三条列为观察/权衡。修复有效且不破坏 A-16/A-15。

**状态**：分支 `rsi-pi-inkling-20261203` 基于 6f2243c，A-17 修复 + 判据 + 报告在分支工作区，**未推送**（用户此前指令"先不推送"，本轮最高授权下仍暂缓推送，待统一推送）。
