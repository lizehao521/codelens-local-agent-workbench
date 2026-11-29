# A-14 给 CodeLens 双开的「权限契约」架构输入资料包（联网资料 + 内核现状）

> 用途：注入 A/B 双开对抗派单，作为「整体架构优化与扩展」的资料依据。
> 本轮定位：续 A-12（π 单调护栏）/ A-13（Harness 分层骨架），新增**统一权限契约（Permission Contract）治理层**——把散落在 gateway / sandbox-permission / GovernancePort 的权限规则，收敛为一份**可组合、可衰减、可撤销、可审计、fail-closed** 的一等契约。
> 红线不变：`tests/` 不改；产物放 `server/candidates/`，命名 `a14-*.candidate.ts`；promote 到 CI 需单独授权；账本/tasks.json/CI 尺子不改；不得修改现有 src 文件（本轮为**新增架构模块**，非就地改写）。

---

## 第一部分：联网资料要点（2026-11-29 检索）

### 资料 1｜Cedar / OPA 策略即代码 + AWS 2026 多 Agent 三层策略

- **策略即代码（policy-as-code）**：权限写成声明式策略（Cedar / OPA Rego），以「可分析、可验证」为核心，静态分析 + 运行时评估保证一致。Cedar 内核经 Dafny 形式化验证；OPA/Rego 生态最成熟。
- **AWS 2026-07 安全博客**用 Cedar 给多 Agent 调用链写三层策略：
  1. **Agent → 工具**：信任分、命名空间、生命周期约束；
  2. **Agent → Agent 委托**：不超过 5 跳，子任务必须是已注册能力的**子集**；
  3. **回溯原始用户**：角色、MFA、委托深度（RFC 8693 on-behalf-of）。
- **时序策略（temporal policy）**：任务完成或截止后权限**自动过期**——解决传统 IAM「任务凭证活得比任务久」的 standing-permission 问题。被攻陷会话到期即失效，显著缩小 blast radius。
- **执行点纪律**：策略引擎必须接在**工具调用边界**——模型决定行动之后、工具执行之前；拒绝时返回结构化错误供 Agent 报告，**不要静默重试循环**。
- **反模式**：① 把策略当合规文档（漂亮的策略文件从没接进执行路径）；② 过度细分策略（几百条超具体规则不可维护，应基于资源属性/标签）；③ 忽略数据分级前提；④ 只测 happy path（必须 fuzz 对抗输入、显式验证 fail-closed）；⑤ 让产品压力侵蚀 deny-by-default。

### 资料 2｜Legant：编码 Agent 的签名委托令牌（scoped / time-boxed / attenuating / revocable / auditable）

- **角色编译为委托授权（delegation grant）**，权限在**签名令牌**里，完全离线校验：
  - `scope` = 能力动词集；`tool allow-list`；`constraint resources` 用标签 `path:` / `cmd:` / `host:`（allow）+ `deny-path:` / `deny-cmd:` / `deny-host:` / `deny-tool:`（deny，**deny 覆盖 allow**）。
  - 能力动词映射：`fs.read` / `fs.write` / `shell.exec` / `net.fetch` / `agent.spawn` / `mcp.call` / `other`（**未知工具 fail-closed**，需显式授权）。
- **衰减（attenuation）**：子 Agent 继承父的 deny，**只能加更严的约束**，不能放宽；子令牌由 `mint --parent` 从父派生。
- **撤销（revocation）**：可中途 kill 一个 Agent；签名密钥与 feed 故意放在 Agent 可写根目录**之外**——否则 Agent 能读签名密钥或回滚自己的撤销记录。
- **路径解析**：所有路径先经 symlink 解析到真实绝对目标，再做 root 检查，`../../etc/passwd` 与预埋 symlink 都逃不出去。
- **缺失能力**：Coding agent 给的是 mode（auto/bypass）而非规则；Legant 补上「allow everything EXCEPT」的细粒度 deny。

### 资料 3｜OpenFGA《Authorization for Agents》四种模式 + MCP 安全最佳实践

- 四种授权模式：① **任务型授权**（Agent 初始零权限，按任务签发带过期的窄权限）；② RAG 授权；③ MCP Server 授权（角色+组+时间约束）；④ Agent 作为一等主体。区分「第一方 / 第三方」授权域。
- **必须规避的反模式**：
  - **令牌透传**：MCP Server 把客户端令牌原样转给下游 → 绕过限流与 audience 控制、审计断链、沦为数据外渗代理。
  - **混乱代理人**：静态 client_id + 动态注册 + 同意 cookie 叠加 → 可跳过用户授权；缓解：逐客户端征得同意、redirect_uri 精确匹配、state 一次性短时效。
  - **会话当认证**：规范明确「MCP Servers MUST NOT use sessions for authentication」——session ID 只能是安全随机值并绑定用户。
- **时间维度**：短时效、细粒度、限定受众的令牌 + 即时（JIT）授权 + 沙箱化执行。

### 资料 4｜意图感知授权（Zero Trust CI/CD, arXiv 2504.14777）

- 身份只是开始；授权决策要消费者（justification）：`input.justification.approval`、`input.deployment.window`、`input.sla_breach` 作为一等属性，由策略引擎在决策点实时评估。
- 静态 IAM 不评估「为什么」：审批记录、时间窗、运行时元数据都进策略决策。
- 借 OPA/Cedar 把审批、时间约束、运行时信号建模进控制回路，落到 credential broker 的执行边界。

### 资料 5｜「AI 项目真正该补的是权限边界」（行业评论）

- 真正安全边界不是 OAuth（只解决「是否授权连接」），而是「登录后能做什么」。用户授权 Stripe ≠ Agent 应默认拥有支付/退款/SQL/migration/生产数据全部权限。
- 最小权限三层设计：身份分离（用户/Agent/工具服务三方各自可验证）、任务即权限、预过滤 + fail-closed。

---

## 第二部分：CodeLens 内核权限现状（督导逐文件核对，非猜测）

### 已具备（生产级）

| 能力 | 实现 | 关键性质 |
|---|---|---|
| 单一策略决策点 | `services/tools/security-gateway.ts` `runGateway` | schema → 沙箱 path-jail → SSRF 预检 → 风险升级 → 后果预览；`assessRisk` 运行时升级表 |
| 命令执行单向升级 | `security-gateway.ts` `exemptCategory` | `sys.exec` **永不返回豁免类别**，结构上无法被自动放行；落到 none 时兜底拒绝 |
| 审批档分级 | `assessRisk` | none/soft/hard/two_step；风险随参数升级（未知 HTTP 方法 fail-closed 按高危） |
| 沙箱权限配置 | `services/tools/sandbox-permission.service.ts` | allowDirs 白名单（realpath 校验）+ autoApprove 三类（fsDestructive/purge/httpWrite），运行中原地更新即时生效 |
| 能力目录（只读观测） | `services/capability/capability-registry.service.ts` | enabled/wired 双口径，零统计必须压 enabled=false，降级不抛错 |
| 沙箱权限仓储 | `repositories/sandbox-permission.repository.ts` | 持久化单一事实源 |

### 架构级缺口（本轮权限契约要补的）

1. **权限规则散落、无统一契约**：能力动词/审批档/path-jail/SSRF/豁免分散在 gateway、sandbox-permission、tool 定义里，没有一份**可组合、可验证、可 exchanged** 的契约对象。
2. **无委托链（delegation chain）**：A-13 的 `GovernancePort.narrowPermissions` 只做「子集收窄」，没有令牌签名、受众绑定、跳数上限、委托深度、on-behalf-of 原始用户回溯。
3. **无时间维度**：没有「任务完成/截止即过期」的 temporal authority，standing permission 问题未解。
4. **deny-overrides-allow 未系统化**：sandbox-permission 的 autoApprove 是「allow 三类」，缺显式 deny 规则覆盖 allow 的通用机制；MCP annotations 的信任边界未纳入契约。
5. **无 fail-closed 的未知能力处理**：新工具/未知能力动词的拒绝逻辑是逐处硬编码，没有契约层统一兜底。
6. **审计不可组合**：审批决策写 run-state 是扁平追加，没有「谁（原始用户）代表谁（agent）在什么契约下于何时做了什么」的链式证据。
7. **token 透传 / audience 绑定缺失**：BYOK / MCP key 的传播没有「每跳受众校验、拒绝透传」的契约层防线。

---

## 第三部分：本轮整体架构目标（A-14）——统一权限契约治理层

**不是局部改一个函数，而是新增一个权限契约架构层**（放 `server/candidates/`，命名 `a14-*.candidate.ts`），把散落权限规则收敛为可验证的一等契约。双开分工（对抗视角）：

### A 侧主题：权限契约内核 + 委托链（Contract Core & Delegation）
- 设计**权限契约对象**：能力动词（fs.read/fs.write/shell.exec/net.fetch/agent.spawn/mcp.call/other）+ 资源标签约束（allow path/cmd/host + deny 覆盖）+ audience 绑定 + 有效期（temporal）+ 信任分。
- 设计**委托链**：签名/校验端口（可注入）、子集衰减（子契约能力 ⊆ 父、deny 只增不减）、跳数上限、on-behalf-of 原始用户回溯、`mint --parent` 派生、revoke 与 fail-closed。
- 输出：类型定义 + 纯逻辑（不碰 DB/network/现有 gateway）+ 与 `security-gateway` / `GovernancePort` 的集成契约说明。

### B 侧主题：策略决策点 + 审计证据链（Decision Point & Audit Evidence）
- 设计**统一决策点**：契约 × 请求上下文（含意图 justification、时间窗）→ allow/deny/ask 的结构化裁决；deny-overrides-allow；未知能力 fail-closed；拒绝返回结构化错误（不静默重试）。
- 设计**审计证据链**：每次决策记录原始用户、委托深度、契约 digest、裁决理由，形成可验证链（tamper-evident，哈希链式）；与 run-state 的对接契约。
- 输出：类型定义 + 纯逻辑管线 + 与现有 approval / run-state / capability-registry 的集成契约说明。

### 对抗要求（双方互审，架构分层专项）
- A 攻 B：决策点是否存在 fail-open（未知能力放过、deny 被 allow 覆盖、过期契约仍生效、证据链可篡改/回溯）、与现有 gateway 冲突、不可落地。
- B 攻 A：委托链是否存在权限放大（子元素集校验漏洞、deny 被放宽、跳数绕过、audience 透传、撤销可回滚、签名端口可被注入弱实现）、状态不一致、分层混杂。

### 验收标准
- 架构模块全部新增在 `server/candidates/`，`tests/` 零改动，`src/` 零改动。
- 督导写真探针：对双方产出的核心纯逻辑逐一实测（委托子集衰减、deny 覆盖、temporal 过期、未知能力 fail-closed、审计链篡改检测、audience 绑定），不采信自报。
- 全量回归：vitest 242 文件基线、CI 判据 21/100、typecheck EXIT=0。
- 够格则同步 repo-push 提交推送；不 promote 到 CI（除非单独授权）。
