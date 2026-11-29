# A-15 联网资料包 · 预算守卫自治（Budget-Guarded Autonomy）与分层资源治理

> 2026-11-29｜A-14 权限契约治理层已落地（commit 3a4f338）；A-15 延续 Rsi/π 自迭代闭环。
> 主题定位：**从"能不能做"演进到"做多少"** —— 给权限契约加上可执行的资源预算维度与运行时熔断。
> 本资料包由督导联网搜集，注入 A/B 双开对抗派单（零工具 / plan 模式 / 输出纪律）。

---

## 一、为什么是 A-15：内核缺口定位

A-14 已实现（已落地 src/）：
- 统一权限契约对象（能力白名单、audience、temporal 有效期）
- 委托链（能力只减不增、deny 只增不减、depth 跳数上限）
- 决策点（allow/deny/ask）+ tamper-evident 审计链
- 撤销登记簿（revokeVersion 单调、rootId 级联、fail-closed）

A-14 **未覆盖**的治理维度（本轮缺口）：
1. **资源预算**：契约有能力白名单，但没有 token / 成本 / 时钟时间 / 工具调用次数的量化上限。
2. **调用前拦截**：现有 gateway 校验在"能力是否允许"层，没有"本次调用是否超出预算"的 pre-flight 检查。
3. **熔断/降级**：无 token-velocity 熔断、无失败率熔断、无 loop detector。
4. **分层预算**：无 job/agent/function 三级预算分配，无"耗尽本级不向上级联"语义。
5. **委托预算天花板**：父契约可衰减能力，但不能给子契约设一个子不可超越的支出上限。

---

## 二、权威资料要点

### [1] Budget-Guarded Autonomy (BGA) — agentic-design.ai
> "Hard, enforced per-task and per-session budgets on tokens, dollars, wall-clock time, and tool-call count that are **checked before each call** and pause or terminate execution, rather than after-the-fact cost alerts."

核心机制：
- **pre-flight budget check**：下一次调用到达 provider 之前抛出 budget-exceeded stop。
- **token-velocity circuit breaker**：失控循环时跳闸。
- **loop detector**：无进展循环（no-progress cycles）停止。
- **delegated budget ceilings**：父 agent 授予子 agent 支出 cap，子不可超越。
- 与 cost-aware-model-selection 区别：后者只路由便宜模型，不强制上限/不停止支出。

### [2] Microsoft 零信任 AI 防御目录 · 资源治理与滥用预防
- 限制：提示/响应大小、步骤数、递归深度、衍生 agent 数、工具调用次数、实际运行时间、每任务支出。
- 手段：幂等性、取消机制、队列、舱壁隔离、**断路器**、更便宜的备用模型。
- 映射 OWASP LLM10（无限制消费）、MITRE ATLAS AML.M0004（限制 AI 模型查询数量）、NIST AI RMF。

### [3] Agent Contracts 形式化框架（arXiv 2601.08815）
Agent Contract 七元组 C=(I,O,S,R,T,Φ,Ψ)：
- R = 多维资源预算；T = 时间约束；Φ = 成功判据；Ψ = 终止条件。
- 结论：主流框架（LangGraph/AutoGen/CrewAI/ADK/Bedrock 等）都提供 operational controls（迭代上限/超时/限流），但**没有形式化治理层**（成本预算、时间截止、成功判据、委托守恒律）。

### [4] LCS-003 Agent Permission Standard（llmconsent.org）
- Hard limits：spend caps、rate limits、allowed domains、cooldowns、per-action confirmation。
- Circuit breakers：maxSpendPerHour / maxActionsPerHour / unusualActivityThreshold / emergencyStop。
- 多级确认（multi-signature）：高风险动作需多确认。
- `revokePermission(permissionId, revokeChildren)` —— 与 A-14 rootId 级联呼应。

### [5] 层级化预算分配（tianpan.co / Dify 社区共识）
三级预算：
- **job 级**：整体任务硬上限（如 500k token）。
- **agent 级**：按预期复杂度分配 job 预算的一部分。
- **function 级**：单次工具调用最严格限制。
- **耗尽本级不向上级联**（类比 Linux cgroups）。
- 分级反应：正常 → 接近预算(压缩/降级) → 到预算(暂停/告警) → 超预算(终止)。
- 自适应并发（AIMD）：从并发 2 起，延迟达标增、429/超预算减。

### [6] World AI Protocol — usage allowance 自动递减
- 每次授权带 allowedCalls，调用成功自动递减；归零时授权自动移除。
- time-bound（start/end）+ function-level 权限 + agent signature 同意。

---

## 三、映射到 CodeLens 内核的候选架构（供双开发挥，非定论）

建议 A-15 候选聚焦**纯函数治理内核 + 可注入端口**，延续 A-14 的分层风格：

- **类型层**：`Budget`（token/costMs/toolCalls/wallClockMs）、`BudgetUsage`、`BudgetDecision`、`SpendRequest`。
- **端口层**：`ClockPort`（注入时间，便于写真）、`MeterPort`（计量）。
- **预算内核层**（纯函数）：
  - `preflight(usage, budget, request)` → allow | degrade | pause | terminate（分级反应）。
  - `consume(usage, request)` → 新 usage（自动递减，绝不超额）。
  - `remaining(budget, usage)` → 剩余量（本级耗尽不级联）。
  - `isExhausted(usage, budget)` → bool。
- **委托预算层**：
  - `attenuateBudget(parentBudget, childRequest)` → 子预算（子 cap ≤ 父剩余，单调收紧）。
  - `delegatedCeiling` 随委托链传递，子不可放宽。
- **熔断层**：
  - `tokenVelocityBreaker(samples, threshold)` → 跳闸判定。
  - `loopDetector(recentSignatures)` → 无进展循环判定。
  - `circuitState` 半开/冷却语义。
- **fail-closed 纪律**：预算字段非法（NaN/负数/非整数）、usage 超预算、委托放宽预算——一律拒绝，不放行。

## 四、对抗焦点（写入双开任务书）

- A（实现者）重点证明：预算不可被绕过（调用前拦截、递减不可回滚、委托不可放宽、本级耗尽不级联）。
- B（审判者）重点攻击：
  - 竞态/TOCTOU：preflight 与 consume 之间是否被并发调用放大？
  - 计量欺骗：request 自报 token 数能否低报？是否需服务端 meter？
  - 熔断误跳闸/漏跳闸：边界值、冷却期、半开窗口。
  - 委托预算：子能否通过多次小委托累积超过父 cap？
  - 分级反应：degrade/pause 状态能否被重置绕过？
- 追调用方：所有 finding 必须追到真实调用路径，拒绝对策性误报。

## 五、红线（不变）

- 不改 tests/、账本、tasks.json、CI 判据尺子。
- A-15 候选先放 `server/candidates/`，promote 到 CI / 接入 src 需单独授权。
- 遇需拍板问题先记录，继续推进。
- 写真探针实跑才算数；督导仲裁不采信自报。

## 六、来源

1. https://agentic-design.ai/patterns/resource-aware-optimization/budget-guarded-autonomy
2. https://learn.microsoft.com/zh-cn/security/zero-trust/catalog-ai-defense-capabilities/resource-governance-abuse-prevention
3. https://arxiv.org/pdf/2601.08815.pdf （Agent Contracts 形式化框架）
4. https://llmconsent.org/standards/lcs-003 （Agent Permission Standard）
5. https://tianpan.co/zh/blog/2026/04/12/backpressure-in-agent-pipelines-when-ai-generates-work-faster-than-it-can-execute
6. https://togithub.com/geekmanu/world_ai_protocol （usage allowance 自动递减）
