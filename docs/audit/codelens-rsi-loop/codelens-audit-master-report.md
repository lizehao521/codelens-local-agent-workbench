# CodeLens 全库自迭代审计 · 总进度报告

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 模式：A/B 双开 Rsi/π 对抗审计 → 督导独立探针/追调用方裁决 → TDD 判据（红基线）→ 修复 → 复验 → 全量验收 → 推送仓库。

## 一、已完成的闭环（按时间倒序）

| 轮次 | 范围（架构层） | A 目标 | B 目标 | 采纳修复 | 判据 | 推送 commit |
|---|---|---|---|---|---|---|
| A-13 | 内核**整体架构**优化扩展（对抗模式） | 编排/会话谱系架构 | 资源装配/记忆治理架构 | **整体架构扩展**：联网资料（Harness 六维/Codex Thread-Turn-Item/Pi Resource Loader/三层记忆门控）驱动，A/B 各写一整层模块→对抗互审各 8 条 finding（含架构分层专项）→督导仲裁+写真探针 17/17，甄别误报并修终版 2 真 bug | 2 条架构候选（未 promote） | `1e865b0` |
| A-12 | 内核架构优化扩展（对抗模式） | 设计护栏 | 互攻对方实现 | **架构扩展**：联网资料驱动 + 双开对抗，A/B 互破对方 P0 fail-open，督导仲裁综合；探针 14/14 | 1 条护栏候选（未 promote） | `d11f813` |
| A-11 | 全局收官复验 | 全量验收 | 红线核对 | **全绿**：242 文件/2424 passed、CI 判据 21/100、typecheck EXIT=0、源码树一致、镜像干净 | 无（空轮） | 无（空轮） |
| A-10b | L2/L1 深层 Eval | runner/propose/picker | suites 判据 | **零真 bug**（12 条 finding 全驳回/降级；探针 5/5） | 无（空轮） | 无（空轮） |
| A-10a | L2/L1 深层纯逻辑 | judge 判据 | plan 准入/RSI 门禁 | **零真 bug**（12 条 finding 全驳回/降级；探针 6/6） | 无（空轮） | 无（空轮） |
| A-9b | L3 第二轮 写入/策略/锻造 | fs-write/sys-exec.policy | tool-forge 系列 | **零真 bug**（10 条 finding 全驳回/降级；P0 模板注入实证驳回；探针 19/19） | 无（空轮） | 无（空轮） |
| A-9a | L3 第二轮 执行/网络/解析 | path-jail/sys-exec | http-request/expression/MCP适配 | **零真 bug**（12 条 finding 全驳回/降级；探针 21/21） | 无（空轮） | 无（空轮） |
| A-8 | L4 DataLayer 剩余 repos（第二轮起点） | memory 6 repos | 治理/元数据 9 repos | **零真 bug**（12 条 finding 全驳回/降级；督导探针 6/6 坐实既有防线） | 无（空轮） | 无（空轮） |
| A-7 | 存量授权事项清账 | D-02 key 泄露面 + D-03 promote 裁决 | D-10 架构决定 + D-03 对抗 | D-02 结案（代码层零真 key 落盘、无缺口）；D-03 14 条 A 系列判据全 promote（驳回 A 的 3 条误排除）；D-10 结案（维持现状，审批前已有复核闸） | CI 判据通道 +14（21 文件/100 tests） | `9863078` |
| A-6 | 待排期并发缺陷 | D-04 修复方案 | D-07 修复方案 | D-04 rate-limit owner 令牌修复抢断 TOCTOU；D-07 裁决降级观察（单进程不可触发+修复代价大） | 4 项（1 文件） | `344247b` |
| A-5 | L1 表现层（收官） | 对话区+工具时间线+SSE解析 | 设置·MCP 面板+状态管理 | **零真 bug**（18 条 finding 全驳回/降级；1 条 P2 controller 竞态降级待排期）；顺带补齐 3 处早期漏同步修复（db 命名参数实现/checkpoint pinned 删除保护/ProviderZone 能力刷新） | 无（空轮） | `bbb9855` |
| A-4.3 | L2 四段全审 | controllers+routes | repositories+services | 深判 baseUrl 绕过（SSRF/key 泄露）；恢复码 500 上限（老会话不可恢复） | 6 项（2 文件） | `2b4789b` |
| A-4.2 | L2 controller | （督导独立发现） | 同 | 恢复码重生补设备归属校验（会话劫持缺口） | 3 项 | `58623bc` |
| A-4.1 | L2 中间件链 | 限流/并发/错误闸 | 边界/时序 | **零真 bug**（10 条 finding 全部驳回） | 无 | 无（空轮） |
| A-3.5 | L3 AgentLoop 核心（收官） | 纯函数/主循环 | 收尾/记账/中止 | createdFiles 补 overwrite/append；trace 抛错记 error | 7 项 | `2862349` |
| A-3.4 | L3 ToolExecutor 执行体 | 审批闸/修订/回滚 | 中止/超时/重试/记账 | 中止竞态修复（aborted 单监听器结算 race） | 4 项 | `c02a2bd` |
| A-3.3 | L3 工具网关/注册表 | security-gateway.ts | registry.service.ts | HTTP 方法 fail-closed 分级；overwrite 保留用户禁用 | 10 项（2 文件） | `ea7e6b2` |
| A-3.2 | L3 调用解析/上下文 | call-resolver.ts（督导自审） | context-manager.service.ts（督导自审） | 畸形 tool_calls_json try-catch | 4 项 | `e571548` |
| A-3.1 | L3 双通道 | channel-router.service.ts | native-channel.ts | shouldDegrade 正则收紧；probe 合并值回写；首 token 误标；警告文案 | 3 项 | `cf1bd32` |
| A-2.3 | L4 MCP Client | mcp-manager.service.ts | mcp-config.store + mcp-command | ADS/尾随点/解释器绕过；save 原子写；load schema；connect 串行化 | 9 项 | `17e13e8` |
| A-2.2 | L4 Provider 适配 | tool-call-normalizer.ts | rate-limit.ts | 无 index 调用串台；对象帧丢分片；错误覆盖；时钟回拨等待 | 8 项 | `e1c8d72` |
| A-2.1 | L4 DataLayer | repositories/db.ts | checkpoint.repository.ts | 命名参数对象契约；delete 绕过 pinned | 3 项 | `c47c41b`（含早期轮次） |

早期闭环：D1-D5 三真 BUG、E1 MCP annotations 冲突、E2 红队/生命周期、A-1 L3 正则、M1/M2 收敛判据、V1/V2/N1 promote。

## 二、架构覆盖进度（自底向上 4 层）

| 层 | 部分 | 状态 |
|---|---|---|
| **L4 基础设施层** | 首轮：DataLayer / Provider 适配 / MCP Client（3/3）；第二轮：DataLayer 剩余 15 repos（A-8 零真 bug） | ✅ 全部完成 |
| **L3 Agent 编排层** | 首轮 5/5；第二轮：BuiltinTool 执行/网络/解析（A-9a）+ 写入/策略/锻造（A-9b），22 条 finding 零真 bug | ✅ 首轮 + 第二轮全部完成 |
| **L2 API 代理层** | 首轮：中间件链/controller/四段；第二轮：judge 判据 + plan 准入/RSI 门禁（A-10a）、eval 模块（A-10b） | ✅ 首轮 + 第二轮全部完成 |
| **L1 表现层** | 首轮：对话区/工具时间线/SSE/设置·MCP/状态管理（A-5）；第二轮深层纯逻辑随 A-10 覆盖 | ✅ 首轮 + 第二轮全部完成 |

> **自底向上第二轮全量审计已收官**（A-8→A-11）。第二轮共 8 个子轮（A-8、A-9a、A-9b、A-10a、A-10b），A/B 累计报 64 条 finding，督导写真探针 57/57 + 注入实证 + 追调用方裁决后**零够格真 bug**，全部驳回或降级观察；零代码改动、零推送（沿用空轮惯例）。这印证首轮修复后代码质量稳定，第二轮未发现新的 correctness/security 缺陷。
>
> **A-12 转向架构扩展**（对抗模式）：联网资料驱动定位内核唯一系统性缺口——π 自更新无单调接受护栏（Misevolution 风险）。A/B 双开各自实现后互攻，双方各找出对方 P0 fail-open 且缺口互补；督导仲裁综合成终版候选 `a121-monotonic-accept.candidate.ts`（探针 14/14）。候选留 `candidates/` 未 promote（红线待授权），推送 `d11f813`。详见 `codelens-a12-verdict.md` 与 `codelens-kernel-architecture-guidance.md`。

> **A-13 升级为整体架构扩展**（对抗模式，用户强调"不能局部修改、要整体架构优化扩展 + 架构分层"）：联网资料包 `codelens-harness-research-input.md` 注入双开，A 编编排/会话谱系层、B 编资源装配/记忆治理层（各写一整层非局部补丁）→ 互相红队（各 8 条 finding，含架构分层专项）→ 督导写真探针裁决：真 finding 全修（fork 权限收窄/steer 防双活跃/编排内置终止/多源证据门控/按层预算隔离/可信度冲突裁决/端口化分层）、误报甄别（哈希碰撞/重复边/中文提炼）、并抓出双方均漏的语法错误与终版 2 真 bug。终版两个候选 `a13-orchestration.candidate.ts` + `a13-resource-memory.candidate.ts`（分层单向依赖 + 端口可替换），探针 17/17，全部留 `candidates/` 未 promote，推送 `1e865b0`。详见 `codelens-a13-verdict.md`。

## 三、关键技术进展

1. **零工具派单模式**（A-3.3 突破）：解决多 toolcall 必撞 429——源码贴进任务书、模型纯文本分析输出 JSON。A/B 双开恢复正常工作。
2. **督导追调用方裁决**：多轮发现 A/B 会把「gateway 层没校验」误报为漏洞（实际 handler/path-jail 有纵深防御），督导必须追调用方才能正确裁决，避免误改。
3. **回归拦截**：A-3.2 督导补占位 tool_call_id 被全量验收的既存测试否决并撤回——印证「改完必跑全量验收」红线有效。
4. **环境固化**：验收固定 `PATH=/root/.nvm/versions/node/v22.23.5/bin` + `GOROOT=/opt/go1.25 GO_BIN=/opt/go1.25/bin/go GOTOOLCHAIN=local`（node 22.13.1 与 undici 8.12.3 不兼容、默认 GOROOT 1.21.4 与 go1.25 冲突）。

## 四、每轮验收基线（全部 EXIT=0）

- 242 测试文件 / 2424 passed（1 skipped）
- CI guards 21 文件 / 100 passed（A-7 promote 14 条判据后；原 7 文件/33 tests）；行数棘轮 670 文件 / 0 越线
- krsi 一致性 10/10
- 套件地板 3/3、工具契约 21、行数棘轮 670 文件 0 越线
- typecheck 通过；红线 `tests/`、账本、tasks.json、CI 基线/尺子零改动

## 五、待决问题（详见 codelens-decisions-log.md）

| 编号 | 问题 | 状态 |
|---|---|---|
| D-02 | 两把 key 曾明文出现且被限流，建议轮换 | ✅ A-7 结案：代码层零真 key 落盘无缺口，轮换材料待用户自决 |
| D-03 | A-1/A-2.1/A-2.2/A-2.3/A-3.x 新判据留 `candidates/`，未 promote 到 CI | ✅ A-7 已执行：14 条全 promote（21 文件/100 tests） |
| D-04 | rate-limit.ts STALE 抢断 TOCTOU | ✅ A-6 已修复（`344247b`） |
| D-05 | rate-limit.ts 残留锁 30s / Infinity 边界 | 观察项 |
| D-07 | mcp-config.store 并发控制 | 观察（单进程不可触发+修复代价大，A-6 裁决） |
| D-09 | 零工具派单模式已固化 | ✅ 已解决 |
| D-10 | 审批成功路径是否叠加 AI 不可逆复核（架构决定） | ✅ A-7 结案：维持现状，审批前已有复核闸，叠加致权威倒置 |
| D-11 | latestPendingByCallId 命名符/并发修订唯一约束 | 观察 |
| D-12 | 字符vs字节归档预算、mcp 幂等重试契约、durationMs 语义 | 观察 |
| D-13 | resolveTrialTarget 注释陈旧（行为 fail-closed 正确） | 观察 |
| D-14 | iteration 虚高/resume 静默/监听器/usage 欠记账 | 观察 |
| D-16 | `/rsi` 双挂载（两 handler 等价，遮蔽无行为差） | 观察 |
| D-17 | `plugins.toggle` 缺存在性校验（加校验会破坏内置插件禁用，已驳回） | 已驳回 |
| D-18 | deepJudge timeoutMs 无上限（下游 clampTimeout 已钳制，误报） | 已驳回 |
| D-19 | insertVerdicts 事务/limit 上界（上游已处理，降级观察） | 观察 |

> 所有新判据都在 `candidates/`，需用户单独授权才 promote 到 CI（tests/ 红线保留不动）。
