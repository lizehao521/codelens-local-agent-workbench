# A-14 权限契约「落地」审查裁决报告

> 2026-11-29｜用户授权完整落地（改 src + 撤销登记簿 + promote CI）+ 要求「丢给 codelens 双开去研究」
> 交付：5 个 src 正式模块 + gateway 叠加 + 装配链 + CI 判据；双开审查 11 条 finding，写真裁决修 4 真 bug

---

## 一、落地内容（用户授权触碰红线：src/ + CI）

| 项 | 内容 |
|---|---|
| 正式模块 | `src/services/governance/`：permission-contract.ts（契约内核+委托链）、decision-audit.ts（决策+审计）、revocation-registry.ts（撤销登记簿）、contract-gate.ts（gateway 叠加层）、contract-authority.ts（装配门面） |
| gateway 接入 | `security-gateway.ts` GatewayContext 加可选 `contractGate`，runGateway 最终 return 前 `applyContractGate(passed, ctx.contractGate)`；无 ctx 原样放行（向后兼容） |
| 装配链 | runtime 实例化 ContractAuthority（服务端签名密钥来自 env）→ AgentLoopDeps → run-assembly → CallResolver；call-resolver 主路径、approval.service 修订路径、agent-loop resume 路径**三处** runGateway 均注入 contractGate |
| 撤销登记簿 | 服务端 signer 指纹绑定 + revokeVersion 单调 + rootId 级联 + 未登记 fail-closed |
| CI 判据 | `candidates/a14-permission-contract.guard.candidate.ts` promote 到 vitest.ci-guards.config.ts（17 条） |

**启用语义（数据驱动）**：只有显式为会话签发契约（issueRoot）才启用契约校验；未签发会话 gateFor() 返回 undefined → 完全走原逻辑。这是保护现有 2424 测试的关键，也是「装了能力但未默认开启」的已知状态。

## 二、双开审查：A 5 条 + B 6 条，写真裁决

### A 审查（契约内核 + 撤销 + 权威）

| # | 严重度 | finding | 写真裁决 |
|---|---|---|---|
| A-1 | Critical | 未配 serverApiKey 用硬编码兜底 key → 可预测签名伪造契约 | **真 bug**：改为启动时随机密钥（randomBytes），两次启动不同、猜测 key 伪造被拒；判据固化 |
| A-2 | High | approval.service:366 / agent-loop:1225 未注入 contractGate → 绕过 | **真 bug**：三处 runGateway 全部注入（修订/resume 路径补上），写真确认路径覆盖 |
| A-3 | High | applyContractGate 无 ctx 原样放行 → 漏传即绕过 | **设计确认**：与 A-2 同源；三处调用点已全部注入，工厂方法 gateFor 集中产出，漏传面收敛；判据验证无 ctx 向后兼容是必需语义 |
| A-4 | Medium | delegate 未 register 致子契约 isRevoked=true | **驳回（API 误用）**：权威走 delegateFor，内部已 register；写真验证子契约 isRevoked=false |
| A-5 | Medium | toolToResource 生成 `cap.seg` 而 allowPaths 是资源 glob → 约束失效 | **真 bug**：写真确认自定义 `allowPaths=['repo.**']` 永远不匹配（默认 `['**']` 掩盖）；去掉 cap 前缀，判据固化 |

### B 审查（决策审计 + gateway 叠加 + 装配）

| # | 严重度 | finding | 写真裁决 |
|---|---|---|---|
| B-1 | P0 | approval/agent-loop 未注入 contractGate | **真 bug**：同 A-2，已修 |
| B-2 | 中 | decide audience 子域劫持 `app.attacker` | **设计确认 + 缓解**：gateFor 的 audience 取契约自身（固定），不受请求注入影响；直接调 decide 传任意 audience 是 API 误用。写真验证 gateFor 缓解成立 |
| B-3 | 低 | ask 分支返回 CONTRACT_DENIED 而非结构化 ask | **已记录权衡**：契约默认关闭，启用时 ask→deny 是保守 fail-closed（不放行即最安全）；完整 ask 审批流留契约-v2 演进 |
| B-4 | 中 | 未来版本（v6）绕过撤销到 v5 的登记簿 | **写真确认但纵深成立**：isRevoked(v6)=false 属实，但 v6 契约需服务端签名（revoke 会重签版本号），攻击者无服务端 key 无法伪造。签名者指纹绑定是第一道防线 |
| B-5 | 高 | sha256Like 默认 FNV-1a 非加密哈希 → 证据链可碰撞伪造 | **设计确认（注入端口）**：HashPort 可注入，默认仅开发/测试；生产应换加密哈希（装配层传 hasher）。写真验证注入替换可行；写进交付说明 |
| B-6 | 高 | 装了但保护处于关闭态 | **设计确认**：数据驱动启用（保护 2424 测试），需运维主动 issueRoot。已明确写入交付说明与决策日志 |

### 督导写真额外发现（双开均未报）
- **toolToCapability 带点工具名误判**：`calc.evaluate` 因 `includes('.')` 被映射为 `mcp.call`（内置工具名带点）。写真抓出，改为精确 `BUILTIN_CAPABILITY` 映射 + `mcp__` 前缀判定，判据固化。

## 三、写真探针

- 落地审查探针 `codelens-a14-landing-probe.mts`：**11/11 全绿**（修复后）
- 主判据 16/16（落地前红基线确认 FAIL → 落地后全绿）
- 双开审查 11 条 finding 逐条写真：4 真 bug 修、2 驳回/API 误用、5 设计确认/纵深成立

## 四、验收与红线

- 全量 vitest / CI 判据（含新增 17 条）/ typecheck 见最终验收记录
- 红线：本次**经用户授权**改 src/ + CI 判据 include；tests/ 零改动、账本/tasks.json 零改动
- 判据就地留在 candidates/（经 ci-guards include 执行），未搬进 tests/

## 五、交付说明（启用方式）

1. 契约保护默认为**关闭态**（未签发契约的会话走原逻辑）。
2. 要为某会话启用：调用 `runtime.contractAuthority.issueRoot(sessionId, {...})`（当前需通过装配层 API 触发；如需 HTTP 端点/自动按会话签发，是后续演进项）。
3. 生产部署应通过 `config.serverApiKey` 提供服务端签名密钥；未配时用随机密钥（重启失效，契约表亦内存态）。
4. 审计哈希生产应注入加密 HashPort（替换默认 FNV-1a）。
