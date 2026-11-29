# A-14 统一权限契约治理层 — 对抗裁决报告

> 代号 A-14｜2026-11-29｜模式：联网资料指导 + A/B 双开 Rsi/π 自编写 + 对抗互审 + 督导写真仲裁
> 交付：2 个新增候选模块（`a14-permission-contract.candidate.ts` / `a14-decision-audit.candidate.ts`），写真探针 51+17 全绿，commit `0d02a77` 已推送

---

## 一、本轮定位：续 A-12/A-13，下沉到治理层核心缺口

A-12 补了 π 单调接受护栏（自进化安全），A-13 补了 Harness 分层骨架（编排/会话/资源/记忆）。本轮按用户「对抗模式续上、编写代码、编写一份权限契约」的指令，新增**统一权限契约（Permission Contract）治理层**——这是 Harness「决定这一步在什么权限下发生」的核心，也是内核目前散落规则（gateway / sandbox-permission / GovernancePort）缺失的一等抽象。

## 二、联网资料 → 内核缺口映射

| 行业资料要点 | 内核现状 | 本轮契约层目标 |
|---|---|---|
| Cedar/OPA 策略即代码、AWS 多 Agent 三层策略（≤5 跳委托、回溯原始用户） | `GovernancePort` 只做子集收窄，无委托链 | 契约对象 + 委托链（深度/受众/onBehalfOf） |
| Legant 签名委托令牌（scope+deny 覆盖+fail-closed+可撤销+密钥在可写根外） | `sandbox-permission` 仅 allowDirs + 三类豁免 | 能力白名单 + deny 只增不减 + 签名覆盖撤销 |
| 时序策略（任务完成/截止即过期，防 standing permission） | 无时间维度 | `issuedAt/expiresAt` + `isActive` |
| OpenFGA 任务型授权、禁止令牌透传、session 不能当认证 | audience 绑定缺失 | `audienceWithin` 分段匹配 |
| 意图感知授权（justification/时间窗一等属性）、审计 tamper-evident | run-state 扁平追加 | `decide` 结构化裁决 + `appendEvidence/verifyChain` 哈希链 |

资料包：`/workspace/codelens-permission-contract-research.md`。

## 三、双开编写：模型顽疾与督导兜底（如实记录）

A/B 双开各两轮零工具派单，均**无法产出可编译代码**——该模型（nemotron-3-ultra）对「标识符密集的结构化输出」存在系统性吞字：冒号前的键名/类型名被吞掉前半段（`theme`→`":"`、`architecture_summary`→`_summary`、`types_code`→`_code`、`interface Constraint{allowPaths...}`→`{string[];:string[]}`）。JSON 格式与分段标记格式两轮均失败，系 D-22/D-32 已记录顽疾的升级表现。

**但双方的架构设计思路、分层方案、自评弱点均完整输出**。按 A-12/A-13 已固化督导模式：双开提供设计与对抗靶点，督导落成可编译代码。督导综合双方设计 + 资料包 + 内核现状，写成两个骨架候选，再交双开对抗互攻。

**双方自评弱点（对抗靶点）**：
- A：签名载荷字段顺序不稳→验签绕过；deny 合并顺序敏感→构造绕过；revoke 仅布尔位→浅拷贝不同步；audience 裸前缀→回溯链断裂。
- B：前缀/通配资源匹配绕过；委托链只记 justification 无加密绑定→伪造委托深度；verifyChain 只验链完整不验契约摘要一致→历史契约替换后仍通过。

上述 8 点全部在督导落代码时**预先加固**并写真覆盖。

## 四、对抗互审：A 5 条 / B 5 条，督导逐条写真裁决

### A 攻 B（决策点+审计链）

| # | 严重度 | finding | 写真裁决 |
|---|---|---|---|
| A-1 | P0 | decide 所有 Decision 分支缺 `kind` 字段，类型不闭合、审计载荷残缺 | **真 bug**：已补 `kind: allow/deny/ask` 到 5 个分支，探针 B4b/c/d 验证 |
| A-2 | P1 | `segmentMatch` 中间 `**` 立即返回 true，`a.**.b` 误放行 `a.x.y` | **真 bug**：改 `**` 仅末段吸收剩余，中间按字面量（拒绝），探针 B3b 验证 |
| A-3 | P1 | 合法契约轮换后 verifyChain 要求每环摘要=当前摘要，历史链整体失效 | **设计确认**：一链一约有意设计（正是 B 自评弱点3 加固），轮换应起新链，不改 |
| A-4 | P2 | audience `startsWith(parent+'.')` 允许 `service.evil.attacker` 任意深子域 | **观察**：契约委托时 audience 已逐段收窄且深度≤5；decide 侧受众由调用方身份注入，非契约自报，纵深足够 |
| A-5 | P2 | 空模式/空资源 `segmentMatch('','')` 返回 true | **边界缺陷**：已修（空串一律拒绝），探针 B3c 验证 |

### B 攻 A（契约内核+委托链）

| # | 严重度 | finding | 写真裁决 |
|---|---|---|---|
| B-1 | Critical | 撤销后旧凭证（revokeVersion=0 + 旧签名）仍验签通过、isActive 为真 | **真实现象/架构边界**：纯函数层无共享状态，revoke 返回新对象；真撤销需装配层维护版本登记簿（已写入候选注释 + 报告记录 D-37） |
| B-2 | P1 | payload 数组含逗号元素构造规范化碰撞 | **驳回**：encodeURIComponent 把逗号编码为 `%2C`，实测两载荷不同 |
| B-3 | High | 根撤销不级联到已签子契约 | **真实现象/架构边界**：同 B-1，子契约独立载荷，需装配层按 rootId 级联，已记录 |
| B-4 | Medium | 父 allowPaths=[] 时子 spec allowPaths 收窄失效 | **fail-closed 成立**：父空 allow→子也空→决策默认拒绝，安全；仅可用性权衡，不改 |
| B-5 | High | 父 depth=-1/NaN 绕过委托层级限制 | **真 bug**：NaN 已被 isActive 挡住，但 depth=-1→子 depth=0 通过；已在 isActive 加非负整数校验，探针 A6b/c 验证 |

**督导独立对抗探针**（不依赖双开能否报出）：主动攻击 A 侧契约内核 17/17 全绿（规范化碰撞、分隔符注入、NaN/Infinity 时间边界、未签名失败、父已撤销、depth 边界、空能力集、浅拷贝回滚均 fail-closed）——印证契约内核的 fail-open 面已堵死。

## 五、督导仲裁终版（架构分层，用户重点）

**A 侧 `a14-permission-contract.candidate.ts`（类型层 → 端口层 → 契约内核层 → 委托治理层）**
- 类型层：`Capability`（6 动词白名单）、`ResourceConstraint`（allow/deny path/host/cmd）、`PermissionContract`、`DelegateSpec`。
- 端口层：`SignPort` / `HashPort` 可注入替换；`demoSignPort` 仅供探针，生产可换 KMS。
- 契约内核层：`canonicalPayload`（字段固定+数组排序+长度前缀，防验签绕过）、`isActive`（temporal+撤销+字段健全+depth 合法）、`verify`（异常吞掉 fail-closed）、`audienceWithin`（分段子域，防裸前缀）。
- 委托治理层：`delegate`（能力⊆父、deny⊇父、audience 收窄、depth+1≤5、expiresAt 不晚于父、onBehalfOf 不变）、`revoke`（版本号+签名覆盖，防浅拷贝不同步）。

**B 侧 `a14-decision-audit.candidate.ts`（类型层 → 端口层 → 决策层 → 审计层）**
- 类型层：`AccessRequest`/`Decision`(含 kind)/`DecisionError`/`EvidenceRecord`/`HashPort`。
- 端口层：`sha256Like` 可替换。
- 决策层：`decide`（规则优先级 INVALID>UNKNOWN>EXPIRED>AUDIENCE>DENY>ASK>ALLOW，deny 覆盖 allow、未知能力 fail-closed、过期拒绝、结构化错误不静默重试）、`segmentMatch`（段级通配，`**` 仅末段）。
- 审计层：`appendEvidence`（哈希链）、`verifyChain`（逐环 hash+prevHash+seq+contractDigest 一致性，篡改/换约/断链全检测）。

**写真探针 51/51 + 17/17 全绿**：所有对抗真 finding 被拦，误报不影响，端口可独立替换。实跑中先抓出督导代码 4 个 FAIL（B1/B4/B9 通配语义、B15 审计篡改字段未入 hash）并修复，再抓对抗真 bug 3 个并修复——再次印证"实跑才算数"。

## 六、验收与红线

- 全量 vitest：**242 文件 / 2424 passed / 1 skipped**（基线一致）
- CI 判据：**21 文件 / 100 passed**（未 promote）；typecheck **EXIT=0**
- 红线：`src/` 零改动、`tests/` 零改动、CI 配置零改动、账本/tasks.json 零改动
- 候选仅在 `server/candidates/`；推送 repo-push 留痕

## 七、记录未实施（按红线，需单独授权）

1. 两个候选**未 promote 到 CI**、未接入 `src/`——真正落地需：① 授权改 `security-gateway.runGateway` 入口接 `verify+isActive+decide`；② 装配层实现撤销登记簿与子契约级联（B-1/B-3）；③ `GovernancePort`/`sandbox-permission` 迁移到契约对象。记 D-37。
2. 模型对标识符密集结构化输出的吞字顽疾（两轮编写 + B 对抗两次截断）——编写/对抗派单改用「摘要式任务书 + plan 模式 + 禁复述源码」缓解；根治需换输出格式或模型。记 D-38。
3. 契约轮换后的历史链追溯（A-3）——设计为一链一约，轮换起新链，如需跨链追溯需额外链索引。记 D-39。
