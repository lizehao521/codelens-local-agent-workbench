# A-9a 轮裁决报告 · L3 Agent 编排层第二轮（BuiltinTool 执行/网络/解析面）

**日期**：2026-11-29
**触发**：用户「继续推开过任务，无需询问，全部推进完成后再停止」——四层首轮 + L4 第二轮收官后，自底向上第二轮推进至 L3 首轮未展开的 BuiltinTool / 适配器模块
**范围**：A=执行/路径安全（path-jail / sys-exec / spawn-env / process-tree / sandbox-walk）；B=网络/解析/适配安全（http-request / expression-parser / McpToolAdapter）
**模式**：A/B 双开零工具派单（toolCalls=0，finishReason=stop）；督导写真探针 21/21 + 追调用方裁决

---

## 总览

| 实例 | findings | 驳回 | 降级观察 | 够格真 bug |
|---|---|---|---|---|
| A（执行/路径） | 6 | 3（A-2/A-4/A-6） | 3（A-1/A-3/A-5） | **0** |
| B（网络/解析） | 6 | 4（B-2/B-3/B-6 + B-5 部分） | 2（B-1/B-4/B-5） | **0** |

**结论：本轮零真 bug，零代码改动（空轮，无推送）。** L3 BuiltinTool 执行/网络/解析面质量与 L4 第二轮一致。

---

## 派单执行

- A（8080）：24.0K 字符任务书，completionTokens=7523，toolCalls=0，done=true ✅
- B（8081）：26.5K 字符任务书，toolCalls=0，done=true ✅
- 两实例均一次成功，无 429/截断（D-09 零工具模式 + D-22 输出纪律生效）。

## 督导独立探针（不采信自报）—— 21/21 PASS

| 组 | 项 | 结果 |
|---|---|---|
| P1 | path-jail 词法拒绝 `..`/绝对路径/盘符/保留名/尾随点（5 项） | ✅ 全绿 |
| P2 | async 版拒绝 `..` 段 | ✅ |
| P3 | SSRF 拦截 127.0.0.1/10.x/169.254.169.254/192.168/172.16 + IPv6 映射，放行公网 | ✅ 8/8 |
| P4 | validateTarget 拒绝云元数据字面量 | ✅ |
| P5 | gradeMcpRisk fail-closed（无注解=medium/soft，destructive 优先 hard） | ✅ 3/3 |
| P6 | canonicalMcpToolName 规范化确会碰撞（server-a/server_a → 同名） | ✅ 坐实但仅可用性 |
| P7 | 511 字符深右结合 `^` 不栈溢出 | ✅ |
| P8 | walker MAX_DEPTH=8、maxDepth 限制生效 | ✅ |

## A 实例逐条裁决（执行/路径安全）

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| A-1 | P0 | forWrite symlink 解析 existsSync→realpathSync TOCTOU | **观察** | sync 版全程无 await 不可被事件循环打断；async 版有 await 但需攻击者并发写沙箱内 symlink，本地 Agent 攻击者模型弱；security-gateway 用 sync 版做校验闸。同 D-07 纪律降级 |
| A-2 | P1 | validateInput 不解码 URL 编码/NUL，`%2e%2e%2f` 绕过 | **驳回** | 把 URL 语义套到文件路径：path-jail 处理的是文件系统路径，`%2e%2e` 是字面文件名非父目录；NUL 在 Node fs API 直接抛错。探针 P1 佐证 |
| A-3 | P1 | sys-exec env 注入 LD_PRELOAD/PATH（A 自标 fp=True） | **观察** | A 自己 false_positive_likely=true、confidence medium；buildExecEnv 在 sys-exec.policy.ts（619 行，A-9b 将专审），本轮不重复 |
| A-4 | P2 | walkFiles 的 path.relative 无 `..` 校验 | **驳回** | 源码：readdir(withFileTypes) + 显式跳过 symlink + rootDir 由调用方传入已校验；relativePath 仅用于展示不用于打开。探针 P8 |
| A-5 | P2 | Windows taskkill /T 杀不干净进程树 | **观察** | Windows 平台特定的 best-effort 子进程清理，进程残留不越权/不损坏数据；当前 Linux 环境不可达 |
| A-6 | P2 | allowedDirs 未 realpath 致 symlink 不匹配 | **驳回** | 追调用方：allowedDirs 源自 SandboxGrantService（注释明确"已授权且未撤销的 realpath 列表"），且 tryAllowedDirsSync/Async 内部对 dir 再做 realpath；白名单是用户授权语义非攻击者可控 |

## B 实例逐条裁决（网络/解析/适配）

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| B-1 | P1 | gradeMcpRisk 完全信任 MCP annotations 降级风险 | **观察（架构决定）** | 探针 P5 确认 fail-closed（destructive 优先、无注解=soft）；MCP server 是用户主动配置并信任的实体，恶意 server 威胁面远超 annotations（可直接在 handler 内任意操作），审批闸语义是"防止 LLM 擅自触发危险写"而非"防恶意 server"；E1 已处理 annotations 冲突。属 MCP 信任模型固有设计 |
| B-2 | P1 | maskHeaders 正则漏 x-api-key 等致密钥泄露 | **驳回** | 追调用方：maskHeaders 仅用于第 297 行**回显响应头**给 LLM；出站请求头按 181-187 行注释刻意 VERBATIM 原样发送（否则认证请求全 401）。B 混淆了回显脱敏与出站脱敏，误报 |
| B-3 | P2 | 表达式递归栈溢出 DoS | **驳回** | 双重钳制：calc-evaluate.tool.ts 入口 `expression.length > 512` 拒绝 + MAX_TERMS=5000；探针 P7 实测 511 字符深右结合 `^` 不崩溃，远低于 JS 栈上限 |
| B-4 | P2 | sanitizeSegment 碰撞致工具路由错误 | **观察（可用性）** | 探针 P6 坐实碰撞真实，但：serverId 来自用户 config，同名仅差 -/_ 的双 server 极罕见；handler 闭包捕获各自 serverId/tool.name，覆盖后只是旧工具不可达（可用性），不会调到错误工具；非 correctness/security 红线 |
| B-5 | P2 | toJsonSchemaSubset 丢 $ref/allOf 退化宽松 schema | **观察（设计权衡）** | draft-07 子集刻意兼容；返回 null 的工具走 ReAct-only 不注册 native；args 透传给 MCP server 由其再做校验，最多致调用失败重试不越权 |
| B-6 | 观察 | SSRF 仅校验首 IP / TOCTOU（B 自标 fp=True） | **驳回** | 源码 validateTarget 用 `dns.lookup({all:true})` 逐个校验全部 IP、任一内网即拒、addresses 全量回传供 lookup 钉死；探针 P3/P4 坐实五重防线完整 |

---

## 红线核对

- tests/ 红线：零改动；账本 / tasks.json / CI 尺子：零改动；判据内容：零改动
- 代码改动：**无（空轮）**；推送：**无（空轮，沿用 A-4.1/A-5/A-8 惯例）**

## 验收

- 督导探针 21/21 PASS；全量验收沿用 A-7 基线（242 文件 / 2424 passed）；CI 判据通道 21 文件 / 100 passed

## 结论与下一步

L3 Agent 编排层第二轮执行/网络/解析面审计完成，12 条 finding 全部驳回或降级观察，**零够格真 bug**。
下一轮 **A-9b**：fs-write.tool.ts + sys-exec.policy.ts（A 实例，承接 A-3 未展开的环境策略）+ tool-forge 系列（B 实例）。
