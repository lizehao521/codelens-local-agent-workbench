# A-15 真双开对抗复核裁决报告

> 日期：2026-11-29
> 主题：预算守卫自治（BGA）候选的真双开对抗复核——补做上一轮因 NIM key 失效而缺席的 A/B 参与
> 性质：对抗互审 + 写真裁决（实跑才算数）

## 一、本轮与前一轮的区别

上一轮 A-15 候选轮（见 `codelens-a15-verdict.md`）因 NIM key 上游 401，双开缺席，由督导单方写真裁决。本轮两把 key 恢复（实测 models 200 / chat 200，目标模型实调成功），**A/B 双开真正参与**：

| 项 | 数值 |
|---|---|
| A 实例（8080） | 派单 done=true · toolCalls=0 · prompt 9303 / completion 2107 · 97 条输出 |
| B 实例（8081） | 派单 done=true · toolCalls=0 · prompt 1810 / completion 1764 · 108 条输出 |
| 派单纪律 | 零工具、plan 模式、摘要式任务书（禁复述源码） |
| 写真裁决 | 24/24 断言全绿 |

**派单波折（如实记录）**：首轮任务书写了 4KB+ 的语义细节，A prompt 达 21004 tokens，模型把 8192 completion 全烧在 reasoning（2144/2395 行 REASON），DELTA 被截断成一句"达到 max_tokens 上限"。按 D-36 纪律精简到 ~1KB 任务书后重派，reasoning 收敛、正常输出 finding——再次验证「任务书越短、模型越能出结论」。

## 二、对抗 finding 与写真裁决

双开各报 5 条，逐条代入真实候选函数实跑（探针 `codelens-a15-duel-verdict-probe.mts`）：

### A 侧（攻击面：数值与预算绕过）

| # | finding | 裁决 | 写真依据 |
|---|---|---|---|
| A-F1 | 负 usage 注入使预算反向增加 | **驳回** | `validDim` 要求非负整数，`isValidUsage(负)=-false`、`consume→null`、`preflight→terminate` |
| A-F2 | 请求携带预算外维度（customCost）新增无上限维度 | **设计确认** | TS 四维固定读取，额外字段被忽略；decision=allow，无实际风险 |
| A-F3 | budget 为 NaN/Infinity 导致 remaining 算 NaN | **已覆盖** | `Number.isInteger` 拒绝非有限数，preflight 首行 fail-closed |
| A-F4 | attenuateBudget 子请求仅含子集维度→隐性无限 | **驳回** | 四维齐全（值为 0 表示不申请），`take()` 逐维校验 cap，超父返回 null |
| A-F5 | velocityBreaker 空数组 0/0=NaN 触发 open | **驳回** | 真实代码 `samples.length===0` 直接 `return 'closed'`，模型误判 |

### B 侧（攻击面：状态机与委托/并发）

| # | finding | 裁决 | 写真依据 |
|---|---|---|---|
| B-F1 | attenuateBudget 仅检查不预留→并发超支 | **设计确认** | 真实现象：纯函数无共享状态，同一 parentUsage 两次都通过；属装配层职责（原子预留），与已知 #8 同类 |
| B-F2 | coolDown half-open 探测竞态 | **设计确认** | 首行 `state!=='open'` 直接返回；状态机确定，并发属装配层 |
| B-F3 | velocityBreaker 样本不随 closed 清零→即时再熔断 | **设计确认** | 样本窗口是入参由调用方持有；旧样本→open、清窗→closed，函数语义正确 |
| B-F4 | consume 逐维相加非原子→可见中间态 | **设计确认** | consume 是纯函数、无共享写入，不存在中间态；并发原子性属装配层 |
| B-F5 | 委托链无深度限制→指数级放大 | **驳回** | 逐层基于父剩余收紧（lv1 cap 80 用满→lv2 为 null 拒绝；父剩 60 子=60 放行、子=61 拒绝），单调收紧成立 |

**裁决分布**：真 bug **0** · 驳回 **4** · 设计确认 **5** · 已覆盖 **1**。

## 三、对抗结论（有价值的规律）

1. **候选内核经真双开复核未被推翻**：10 条攻击全部无法击穿真实实现，A-15 预算守卫内核（fail-closed + 单调收紧 + 分级反应）稳健。

2. **A 侧 4 条驳回的根因高度一致**：均因任务书给的是「简化语义」（省略了 `validDim`/`Number.isInteger` 校验细节、`samples.length===0` 分支），模型按简化语义推理出"不存在校验"的攻击。这说明**给红队的语义越简化，越容易产出"纸面漏洞"**——写真裁决是必要的过滤层。

3. **B 侧 5 条设计确认的根因一致**：均把「纯函数层无共享状态」这一架构边界误归为内核 bug（并发预留、原子扣减、窗口清零、探测竞态、委托记账）。这些在 A-14 落地阶段已通过 `RevocationRegistry`/装配层解决过同类问题，A-15 落地时应沿用同一模式。

4. **双开这次是"有效参与但零击穿"**：与上一轮"缺席+督导兜底"相比，本轮闭环真实性显著提升——A/B 真读了候选语义、真产出了各自视角的攻击清单，只是全部被写真挡回。

## 四、状态与授权边界

- 候选文件：`server/candidates/a15-budget-guard.candidate.ts`（未改动）
- 写真探针：`/workspace/codelens-a15-duel-verdict-probe.mts`（24/24）
- **红线遵守**：候选仍只在 `candidates/`，**未 promote 到 CI、未接入 src/**（需用户单独授权）
- 双开 key：恢复可用；派单基础设施（dispatch3.mjs + KEYFILE）工作正常

## 五、给下一步的建议

1. A-15 候选质量已由真双开复核背书（零击穿），可考虑授权 promote 到 CI + 接入 src/——落地时把 B 侧 5 条"装配层职责"显式落到 gateway 叠加层（串行计量 + 原子扣减 + 委托记账 + 熔断窗口管理）。
2. 若继续对抗，下一轮可让双开直接审查**落地后的装配层代码**（而非纯函数内核），把并发/状态攻击真正落到可写真复现的层面。
