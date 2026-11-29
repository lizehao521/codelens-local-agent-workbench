# A-15 预算守卫自治（BGA）· 对抗裁决报告

> 2026-11-29｜延续 A-12~A-14 的 Rsi/π 自迭代闭环。
> 主题：从"能不能做"（A-14 权限契约）演进到"做多少"（预算守卫 + 熔断 + 分层治理）。
> 结果：写真探针 46/46 全绿；候选落 `server/candidates/`，**未 promote / 未接入 src/**（红线需单独授权）。

---

## 〇、诚实声明：A/B 双开本轮缺席（重要）

按用户"启动 A-15 双开对抗"的要求，督导先做派单探活：
- 8080（A）/ 8081（B）实例进程存活，`/api/v1/sessions` 返回 200。
- 用 dispatch3.mjs 真实派单探活（ping 任务），上游 `integrate.api.nvidia.com` 返回 **HTTP 401：API Key 无效/过期/无权限**。
- 当前会话 KEYFILE 未设置、env 无 NIM key、无 600 权限 key 文件落盘、实例无服务端 key 池回退（占位 key 被直接转发上游）。

结论：**A/B 双开无法真实派单**（缺有效 NIM key，D-02/D-08 已定性：key 需用户在 NVIDIA 账户轮换，代码层无缺口）。按 D-08 既定纪律「先记录继续推进，督导独立探针 + 督导静态自审替代双开裁决」，本轮由督导兜底完成对抗裁决，**不伪造 A/B 输出**。待用户重新配置有效 key 后，可重派真实双开复核本候选。

---

## 一、资料定位（联网搜集）

资料包：`codelens-a15-budget-guard-research.md`。核心来源一致指向同一缺口：

| 来源 | 关键机制 |
|---|---|
| BGA (agentic-design.ai) | pre-flight 调用前拦截、token-velocity 熔断、loop detector、delegated budget ceilings |
| Microsoft 零信任 AI 防御目录 | 限制步骤/递归/工具调用/耗时/每任务支出；断路器、优雅降级；映射 OWASP LLM10 / MITRE AML.M0004 |
| Agent Contracts (arXiv 2601.08815) | 七元组 C=(I,O,S,R,T,Φ,Ψ)，R=多维资源预算；主流框架缺形式化治理层 |
| LCS-003 | hard limits（spend/rate/cooldown/确认）、circuit breakers、多级确认、级联撤销 |
| 层级化预算 (tianpan/Dify) | job/agent/function 三级、本级耗尽不级联、分级反应共识 |
| World AI Protocol | usage allowance 自动递减、time-bound、function-level 权限 |

内核缺口：A-14 有能力白名单但无 token/成本/时间/调用次数量化预算、无调用前拦截、无熔断、无分层预算、无委托预算天花板。

## 二、候选架构（分层）

文件：`server/candidates/a15-budget-guard.candidate.ts`

- **类型层**：`Budget`/`Usage`/`SpendRequest`/`BudgetDecision`/`ClockPort`/`MeterPort`
- **端口层**：注入时钟与计量（写真可替换）
- **预算内核层**（纯函数）：`preflight`（分级反应 allow/degrade/pause/terminate + block 标志）、`consume`（记账不回滚）、`remaining`/`isExhausted`/`usageRatio`
- **熔断层**：`velocityBreaker`（token-velocity）、`coolDown`（半开冷却）、`loopDetector`（无进展循环）
- **委托预算层**：`attenuateBudget`（子 cap ≤ 父剩余，单调收紧，累积攻击防护）

纪律：fail-closed（非法输入全拒绝）、pre-flight（调用前拦截）、本级耗尽不级联。

## 三、对抗裁决（督导双视角自审 + 写真实跑）

写真主探针：`codelens-a15-probe.mts` → **46/46 全绿**。
督导对抗探针（攻击边界）：11 条，结论如下。

| # | 攻击/发现 | 裁决 |
|---|---|---|
| 1 | NaN/Infinity 注入 token-velocity 样本，伪装低消耗绕过熔断 | **真 bug**：原实现 `hot/总数` 计算把 NaN 当非高消耗，返回 closed；修复为非法样本 fail-closed 跳闸。写真复现→修复→固化 |
| 2 | 多次小委托累积超过父 cap | **驳回**：`attenuateBudget` 基于父剩余计算，调用方递减 usage 后二次委托被收紧；写真证明累积受限 |
| 3 | 子预算请求恰好等于父剩余边界 | **设计确认**：`≤` 放行，不越界；写真覆盖四维边界 |
| 4 | 边界恰好用满全部预算 | **设计确认**：返回 degrade（软着陆）而非硬拦，符合业界"先软着陆再硬挡"共识；request 超剩余才 pause |
| 5 | degrade 不 block 可被上层忽略 | **设计确认**：degrade 是软信号（建议降级模型/压缩），非安全边界；真正硬边界在 pause/terminate 的 block=true |
| 6 | 零预算维度除零 | **已覆盖**：usageRatio 零预算维度未用→0、被用→Infinity，不产生 NaN |
| 7 | 熔断阈值边界（恰好 50%） | **设计确认**：`>` 阈值才跳闸，恰好等于不跳；写真覆盖 |
| 8 | 全 0 预算 | **已覆盖**：立即 terminate（耗尽），fail-closed |
| 9 | preflight/consume 非原子（TOCTOU） | **架构边界**：纯函数层无共享状态；并发放大需装配层用串行计量 + 原子扣减解决，写入候选注释，属落地演进项 |

**真 bug 1 个（已修）；驳回 1；设计确认 4；已覆盖 2；架构边界 1（记录）。**

## 四、验收与红线

- 写真探针：46/46 全绿（含 NaN 绕过修复回归）。
- 候选文件：`server/candidates/a15-budget-guard.candidate.ts`（类型检查通过）。
- **未 promote 到 CI、未接入 src/**（红线需单独授权）。
- 本轮未改 tests/、账本、tasks.json、CI 判据尺子。
- 双开缺席已如实记录，待 key 恢复后重派复核。

## 五、下一步（需用户决定）

1. 是否授权 A-15 候选 promote 到 CI + 接入 src/（gateway 叠加 pre-flight 预算检查 + 装配计量端口）。
2. 是否重新配置有效 NIM key 以恢复真实双开对抗（A/B 复核本候选）。
3. 工作台可操作控制台已就绪，可把 A-15 结果导入（`import-verdict`）。
