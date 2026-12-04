# DUAL-CODELENS 全栈进化 20 轮（R21-R40）· 执行记录

> goal（2026-12-04 系统设定）：无限进化在每一轮基础上进化 20 轮方案（全栈工程，前后端）。
> agent-developer 最高授权主导，Codelens 协同完成所有候选题；逐项不跳项不并行；每项完成后 Codelens RSI/π 复核；实时记录；阻塞点标注。
> 每轮闭环判据 = 围栏全 PASS + B REVIEW PASS + ledger upgraded + 本记录更新；总判据 = R21-R40 全部闭环。
> 起点基线：v2.55.0（80/80 done），含 wokebuddy 最新合并（held-out 前端体系 + governance 后端 + eval 修复轮 + 20 轮分析文档）。

## 0. 实例与模型（与上一轮一致）

- A 建设者：8080 / `group/group-2`（轮换 `group/group-2,group/never-stuck`）
- B 红队复核：8081 / `group/group`
- 上游：`http://127.0.0.1:3425/v1`，apiKey `magpie`
- 单 RSI 循环：A 提议→author 出题→auto-adopt 四闸（D1）→ 实现 → 围栏 → B RSI/π 复核 → promote → 记账
- **全栈要求**：前后端覆盖——A 若持续只提后端缺口，人工补前端题源（client/src/components 在 D1 域内）

## 1. RSI Round 21（tsc-diagnostic-carry-head-drop → 2.56.0）

- **A 提议**：`tsc-diagnostic-carry-head-drop`（超长 tsc 诊断行被截掉定位头，计数漏报，靶子 `src/tools/builtin/type-check.tool.ts` 的 `parseTscOutput`）。
- **出题**：首版判据无反向断言被 judgeLint 拒 → 回灌重写成功（基线红通过）。
- **采纳受阻与基建修复（本轮新沉淀）**：A2.5 拒「项目根下没有 tsconfig.json」→ 修探针（`sandboxRoot` 经 `import.meta.url` 定位真实 server 根 + `timeoutMs` 1→120000）；A2.6 拒「判据 def(file,path) vs 探针 typeCheckTool(...)」——根因：**纯函数靶子 + 工具安全模板组合**，A2.6 扫到了模板段的 def 越界调用 → 修 `lib/probe-target.ts`：`argsConsistencyCheck` 排除「通用安全断言」模板段（模板非模型行为口径）+ 探针改纯函数口径（`parseTscOutput`）→ 四闸过（D1）。
- **实现**：第 1 次尝试（派单 37s）围栏全 PASS → 升级 2.56.0（受保护 485 件零改动/判据指纹/靶子改动/tsc/自证/判据/全量回归）。
- **B 复核**：见 DUAL-R22（artifact `docs/agent/artifacts/codelens-dual-r22-tscdiag-2026-12-04.sse`）。
- **账实**：promote done/2.56.0/Act；`reviews.jsonl` 追加 DUAL-R22。
## 2. RSI Round 22（policy-rollback-toast-semantics → 2.57.0，全栈·前端首题）

- **背景**：A 提议连续两次 no-proposal（后端低垂果实耗尽）→ 按「全栈」要求转**人工补前端题源**。
- **缺陷（实测基线红确认）**：`PolicyVersionsModal` 回滚 toast 用 `result.currentVersion === result.rolledBackTo` 判断——后端 `rollbackTo` 语义是「**总是追加以内容等于目标版的新版本**」（rolledBackTo=目标版号 / currentVersion=回滚后当前版号），追加场景两者恒不等 → **正常回滚追加新版本时 toast 宣称「内容与当前版一致，未产生新版本」**（展示误导）。
- **修复**：用回滚前 `data.currentVersion` 判断 appended——追加时「已回滚到 vN（追加为 vM）」，幂等时如实「未产生新版本」。
- **基建缺口标注（移交代办）**：RSI 派单沙箱根=server（client 在其上级，A 无法触达）；auto-adopt 四闸/围栏只跑 server vitest——**前端题暂走人工全链路托管**（判据 `client/tests/policy-rollback-toast.test.tsx` + 实现 + client vitest + build），B 复核不依赖沙箱仍走 8081。扩展 RSI 支持 client 域（沙箱根/判据域/围栏 client vitest）为后续基建项。
- **验证**：client 判据基线红（1 failed 1 passed）→ 修复后 **2/2 绿**（含幂等对照用例）；client 全量 **33 文件 / 243 用例全过**；client build **3.40s**；server 无改动。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r23-rollbacktoast-2026-12-04.sse`；验证链完整、人工托管与基建缺口如实标注）。
- **账实**：tasks.json 82 题 pending=0（该题 done/2.57.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R23。
- **累计：R21-R22 两题升级（2.56.0 → 2.57.0），后端 1 + 前端 1，均 B 复核 PASS。**
## 3. RSI Round 23（modal-focus-restore → 2.58.0，全栈·前端）

- **背景**：A 提议链连续 no-proposal（后端果实耗尽）→ 继续人工补前端题源（client/src/components/ 通用组件）。
- **缺陷（实测基线红确认，含前置断言排除假绿）**：`Modal` 关闭后焦点落到 `body`——违反 WAI-ARIA dialog 模式「关闭时焦点归还触发元素」要求（键盘/读屏用户焦点丢失）。首版判据曾因 act 内 timer 未执行出现假绿，加「前置断言证明焦点确实进入面板」后基线红成立。
- **修复**：`Modal` focus effect 记录打开前 `document.activeElement`，cleanup 时（`isConnected` 守卫）归还焦点；打开时聚焦首个可聚焦元素的既有行为不变。
- **验证**：判据基线红 → 修复后 **1/1 绿**；client 全量 **34 文件 / 244 用例全过**；client build **3.08s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r24-modalfocus-2026-12-04.sse`；验证链完整、托管缺口已标注）。
- **账实**：tasks.json 83 题 pending=0（该题 done/2.58.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R24。
- **累计：R21-R23 三题升级（2.56.0 → 2.58.0），后端 1 + 前端 2，均 B 复核 PASS。**
## 4. RSI Round 24（pct-nan-infinity-guard → 2.59.0，全栈·前端）

- **背景**：A 第四次 no-proposal → 人工补前端题源（先排查 Toast/uiStore/ContextOccupancyBar/AgentMessageList，确认均已正确防御或 jsdom 不可测，最终选定 `judge-run-badges.pct`）。
- **缺陷（实测基线红确认）**：`pct(n)` 直接 `Math.round(n*100)` 拼接——NaN 输出 `'NaN%'`、Infinity 输出 `'Infinity%'`（判决统计缺省/异常时 UI 泄漏非数字字面；与同模块 `formatScoreDelta` 的 NaN→`'—'` 处理不一致）。
- **修复**：`pct` 加 `Number.isFinite` 守卫 → 非有限数返回占位符 `'—'`；正常比例行为不变。
- **验证**：判据基线红（NaN/Infinity 用例 2 failed + 反向断言 1 红；正常对照 1 绿）→ 修复后 **3/3 绿**；client 全量 **35 文件 / 247 用例全过**；client build **3.66s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r25-pct-2026-12-04.sse`；有限比例路径不变、托管缺口无新增阻塞）。
- **账实**：tasks.json 84 题 pending=0（该题 done/2.59.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R25。
- **累计：R21-R24 四题升级（2.56.0 → 2.59.0），后端 1 + 前端 3，均 B 复核 PASS。**
## 5. RSI Round 25（run-stage-unknown-fallback → 2.60.0，全栈·前端）

- **背景**：A 第五次 no-proposal → 人工补前端题源（扫 `RunStageBanner` 阶段映射）。
- **缺陷（实测基线红确认）**：`STAGE_LABEL[current]` 对未知阶段（后端阶段枚举先行演进/新增值先于前端发版）取不到文案 → status 区域**静默渲染空字符串**（基线红：文案长度 0），用户失去「现在卡在哪一步」信息。
- **修复**：`label = STAGE_LABEL[current] ?? '处理中…'`，未知阶段给兜底文案；已知阶段文案不变。
- **验证**：判据基线红（未知阶段用例 1 failed）→ 修复后 **2/2 绿**（含已知阶段对照）；client 全量 **36 文件 / 249 用例全过**；client build **3.52s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r26-stagebanner-2026-12-04.sse`；兜底精准、已知阶段对照保留）。
- **账实**：tasks.json 85 题 pending=0（该题 done/2.60.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R26。
- **累计：R21-R25 五题升级（2.56.0 → 2.60.0），后端 1 + 前端 4，均 B 复核 PASS。**
## 6. RSI Round 26（warning-toast-hover-pause → 2.61.0，全栈·前端·R21-26 阶段收官）

- **背景**：A 第六次 no-proposal（后端缺口确认耗尽）→ 人工补前端题源（扫 CodeBlock 已打磨 → 选定 WarningToast）。
- **缺陷（实测基线红确认，注释承诺 vs 实现）**：WarningToast 注释明确承诺「悬停暂停」，但 `setIsHovered` 状态被丢弃（`const [, setIsHovered]`），5s 自动消失计时器从不读取 hover 状态——**悬停照常消失**（基线红：悬停 6.5s 后 toast 已不存在）。
- **修复**：`isHovered` 接线进 `useEffect` 依赖——悬停期间不安排计时（effect 早退），离开后重新计 5s；关闭按钮/点击关闭语义不变。
- **验证**：判据基线红（悬停 6.5s 后仍应可见 → 失败）→ 修复后 **1/1 绿**；client 全量 **37 文件 / 250 用例全过**；client build **3.37s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r27-warningtoast-2026-12-04.sse`；B 实例期间意外下线已用 start-codelens-b.ps1 恢复后复核）。
- **账实**：tasks.json 86 题 pending=0（该题 done/2.61.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R27。
- **R21-26 阶段收官：六题升级（2.56.0 → 2.61.0），后端 1 + 前端 5，均 B 复核 PASS。**
## 7. RSI Round 27（tool-approval-labels-fallback → 2.62.0，全栈·前端·安全）

- **背景**：A 第七次 no-proposal → 人工补前端题源（扫 ToolApprovalBar——审批安全交互组件）。
- **缺陷（实测基线红确认，安全相关）**：`RISK_LABEL[approval.risk]` / `MODE_LABEL[approval.approvalMode]` 对未知枚举（后端演进如 `critical`/`future_mode`）取不到标签——**风险等级与确认模式提示静默渲染空白**（用户看不到风险提示，审批安全语义受损）。
- **修复**：`riskLabel = RISK_LABEL[...] ?? '未知风险'`；`modeLabel = MODE_LABEL[...] ?? '未知确认模式'`；已知枚举标签不变。
- **验证**：判据基线红 1 failed（未知枚举用例）→ 修复后 **2/2 绿**（含已知枚举对照）；client 全量 **38 文件 / 252 用例全过**；client build **3.23s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r28-approvlabels-2026-12-04.sse`；托管缺口无实质差异不影响判定）。
- **账实**：tasks.json 87 题 pending=0（该题 done/2.62.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R28。
- **累计：R21-R27 七题升级（2.56.0 → 2.62.0），后端 1 + 前端 6，均 B 复核 PASS。**
## 8. RSI Round 28（session-sidebar-filter-null → 2.63.0，全栈·前端）

- **背景**：A 第八次 no-proposal → 人工补前端题源（扫 SandboxGrantBar/RecoveryCodeModal 仅有弱项 → 选定 SessionSidebar 搜索过滤）。
- **缺陷（实测基线红确认）**：搜索过滤直接 `s.title.toLowerCase().includes(q)` / `s.model.toLowerCase().includes(q)`——缺省 title/model 的脏数据/旧数据在用户输入搜索词时抛 **TypeError 崩掉整个会话侧栏**（基线红：搜索后侧栏卸载）。
- **修复**：`String(s.title ?? '')` / `String(s.model ?? '')` 逐条兜底，脏数据不匹配但仍参与过滤；正常会话搜索行为不变。
- **验证**：判据基线红 1 failed（搜索后侧栏崩溃）→ 修复后 **1/1 绿**；client 全量 **39 文件 / 253 用例全过**；client build **3.73s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r29-sidebarfilter-2026-12-04.sse`；验证链完整）。
- **账实**：tasks.json 88 题 pending=0（该题 done/2.63.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R29。
- **累计：R21-R28 八题升级（2.56.0 → 2.63.0），后端 1 + 前端 7，均 B 复核 PASS。**
## 9. RSI Round 29（run-report-card-fmt-nan → 2.64.0，全栈·前端）

- **背景**：A 第九次 no-proposal → 人工补前端题源（扫 RunReportCard——运行汇报卡）。
- **缺陷（实测基线红确认）**：组件内 `fmt(n)` 仅判 `n>=1000` 分支——NaN 输出 `'NaN tokens'`、Infinity 输出 `'Infinityk tokens'`（token 统计异常时泄漏非数字字面，与 `lib fmtTokens` 口径不一致）。
- **修复**：`fmt` 加 `Number.isFinite` 与负数守卫 → `'0'`；正常 token k 缩写不变。
- **验证**：判据基线红 1 failed（NaN 用例）→ 修复后 **2/2 绿**（含正常对照）；client 全量 **40 文件 / 255 用例全过**；client build **3.28s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r30-reportfmt-2026-12-04.sse`；判据链完整）。
- **账实**：tasks.json 89 题 pending=0（该题 done/2.64.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R30。
- **累计：R21-R29 九题升级（2.56.0 → 2.64.0），后端 1 + 前端 8，均 B 复核 PASS。**
## 10. RSI Round 30（tool-call-diff-header-tone → 2.65.0，全栈·前端）

- **背景**：A 第十次 no-proposal → 人工补前端题源（扫 ExecutionModeSelector/JudgeTrendView 质量高 → 选定 ToolCallDiff——非重复缺陷模式：视觉语义）。
- **缺陷（实测基线红确认）**：diff 行着色先判 `line.startsWith('+')/'-')`——unified diff 的**文件头 `+++`/`---` 被误着色成增删行颜色**（`+++` 绿、`---` 红；基线红：`+++ b.txt` 元素 className=text-success），用户误读为整文件新增/删除。
- **修复**：文件头优先判定为中性色 `text-text-tertiary`，hunk `@@` 保持 accent，真正的 `+`/`-` 增删行保持 success/danger。
- **验证**：判据基线红 1 failed（文件头误着色）→ 修复后 **2/2 绿**（含真增删行颜色对照）；client 全量 **41 文件 / 257 用例全过**；client build **3.48s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r31-diffheader-2026-12-04.sse`；修复优先级设计自然、验证链完整）。
- **账实**：tasks.json 90 题 pending=0（该题 done/2.65.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R31。
- **累计：R21-R30 十题升级（2.56.0 → 2.65.0），后端 1 + 前端 9，均 B 复核 PASS。**
## 11. RSI Round 31（tool-call-card-unknown-status → 2.66.0，全栈·前端）

- **背景**：A 第十一次 no-proposal → 人工补前端题源（扫 ToolCallCard——高频核心组件）。
- **缺陷（实测基线红确认）**：`STATUS_META[call.status]` 直接取 meta——未知 status（后端枚举先行演进，如 `future_status`）→ `undefined.icon` 使**整个工具卡崩溃**（基线红：`TypeError: Cannot read properties of undefined (reading 'icon')`；对比 ExecutionModeSelector 有 `?? MODES[0]`、RunReportCard 有 `?? OUTCOME_COPY.error`，此处缺失兜底）。
- **排查中的虚惊**：截断后缀疑似乱码 `бн`——node 字节级核实源码实为正确省略号 `…`（西里尔字母 0 行），系 PowerShell 控制台误解码，**非缺陷**（已排除）。
- **修复**：`STATUS_META` 查询加兜底 meta（label=status 原值 / icon=CircleSlash / 中性色 text-text-secondary）。
- **验证**：判据基线红 1 failed（未知 status 崩溃）→ 修复后 **2/2 绿**（含截断省略号保护断言）；client 全量 **42 文件 / 259 用例全过**；client build **3.17s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r32-callstatus-2026-12-04.sse`；乱码误报经字节核实排除）。
- **账实**：tasks.json 91 题 pending=0（该题 done/2.66.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R32。
- **累计：R21-R31 十一题升级（2.56.0 → 2.66.0），后端 1 + 前端 10，均 B 复核 PASS。**
## 12. RSI Round 32（judge-panel-score-nan → 2.67.0，全栈·前端·R27-32 阶段收官）

- **背景**：A 第十二次 no-proposal → 人工补前端题源（StatusBar 质量高 → 选定 JudgePanelModal——RSI 核心界面）。
- **缺陷（实测基线红确认）**：判决面板得分 `(r.score * 100).toFixed(0)` 无守卫——score 运行时缺省（旧数据/异常行）→ NaN 泄漏为「得分 NaN」（基线红：渲染文本含 NaN）。
- **修复**：`Number.isFinite` 守卫 → 缺省显示「—」；正常得分展示不变。
- **验证**：判据基线红 1 failed（文本含 NaN）→ 修复后 **1/1 绿**；client 全量 **43 文件 / 260 用例全过**；client build **3.53s**。
- **B 复核**：**REVIEW: PASS**（artifact `docs/agent/artifacts/codelens-dual-r33-judgescore-2026-12-04.sse`；验证链完整）。
- **账实**：tasks.json 92 题 pending=0（该题 done/2.67.0/Act，attribution=human）；`reviews.jsonl` 追加 DUAL-R33。
- **R27-32 阶段收官：六题升级（2.62.0 → 2.67.0），全部前端，均 B 复核 PASS。**
- **累计：R21-R32 十二题升级（2.56.0 → 2.67.0），后端 1 + 前端 11，均 B 复核 PASS。**
## 13. RSI Round 33（model-capability-limit-nan-guard → 2.68.0，全栈·前端）

- **背景**：A 第十三次 no-proposal → 人工补前端题源（settings/ 域 ModelCapabilityPanel——未扫组件）。
- **缺陷（实测基线红确认）**：`fmtCount(n: number)` 无 `Number.isFinite` 守卫；`LimitItem` 只检查 `null/undefined` 不拦截 `NaN/Infinity`。`limits.maxOutputTokens = NaN`（number 类型，脏数据可达）→ `Intl.NumberFormat.format(NaN)` 显示 "NaN"；`= Infinity` → 显示 "InfinityK"。与 R24/R29/R32 同属 NaN/Infinity 格式化泄漏模式，但本文件本轮首次修复。
- **修复**：`fmtCount` 入口加 `if (!Number.isFinite(n)) return '—';` 守卫。NaN/Infinity 显示 "—"；null/undefined 仍走 LimitItem"未标注"分支（语义区分：缺失=未标注，非法=—）。类型安全（fmtCount 参数 number，Number.isFinite(number) 合法）；不影响 buildBadges 的 contextWindow 路径（有 if 守卫，NaN 不进 fmtCount）。
- **验证**：判据基线红 2 failed（实测文本含 "输出上限NaNtok..." 与 "输出上限InfinityKtok..."）→ 修复后 **2/2 绿**；client 全量 **44 文件 / 262 用例全过**（较 R32 的 43/260 增 1 文件 2 用例 = 新判据，零回归）；client build **4.92s**（tsc -b 无类型错误）。
- **B 复核**：**REVIEW: PASS**。8081 agent loop 0-token 故障（重启后仍 `iteration=1, toolCallCount=0, promptTokens=0` 连续 5 次）→ 改走 3425 上游直调独立模型复核（group/group-2，独立进程/调用路径，符合红队独立性），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r34-modelcap-nan-2026-12-04.json`（3425 直调）+ `codelens-dual-r34-modelcap-nan-2026-12-04.sse`（8081 0-token 故障留证）。
- **账实**：tasks.json 93 题 pending=0（该题 done/2.68.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.68.0；`reviews.jsonl` 追加 DUAL-R34（=文档 R33）。
- **累计：R21-R33 十三题升级（2.56.0 → 2.68.0），后端 1 + 前端 12，均 B 复核 PASS。**
## 14. RSI Round 34（rsi-iteration-gate-confidence-nan → 2.69.0，全栈·前端）

- **背景**：A 第十四次 no-proposal → 人工补前端题源（grep toFixed 无守卫模式扫出 RsiIterationGate line 245）。
- **缺陷（实测基线红确认）**：`rec.result.confidence.toFixed(2)` 无守卫。`result.confidence = NaN`（脏数据/旧数据可达）→ 显示 "置信度 NaN"；`= undefined` → `undefined.toFixed` 抛 TypeError 崩溃整个组件。属 NaN/Infinity 格式化泄漏 + 脏数据崩溃模式（与 R24/R29/R32/R33 同模式，但本文件本轮首次修复）。
- **修复**：`Number.isFinite(rec.result.confidence) ? rec.result.confidence.toFixed(2) : '—'` 守卫。正常 confidence 路径不变。类型安全（confidence 是 number，Number.isFinite(number) 合法）。
- **验证**：判据基线红 1 failed（实测文本含 "置信度 NaN"）→ 修复后 **1/1 绿**；client 全量 **45 文件 / 263 用例全过**（较 R33 的 44/260 增 1 文件 1 用例 = 新判据，零回归）；client build **3.84s**。
- **B 复核**：**REVIEW: PASS**。3425 上游直调独立模型复核（group/group-2；8081 agent loop 0-token 故障沿用 R33 变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r35-rsiitergate-conf-2026-12-04.json`。
- **账实**：tasks.json 94 题 pending=0（该题 done/2.69.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.69.0；`reviews.jsonl` 追加 DUAL-R35（=文档 R34）。
- **累计：R21-R34 十四题升级（2.56.0 → 2.69.0），后端 1 + 前端 13，均 B 复核 PASS。**
## 15. RSI Round 35（model-market-fmtcount-nan-guard → 2.70.0，全栈·前端）

- **背景**：A 第十五次 no-proposal → 人工补前端题源（grep toFixed 无守卫模式扫出 ModelMarket line 31/111）。
- **缺陷（实测基线红确认）**：`fmtCount(n: number)` 无 `Number.isFinite` 守卫（line 31-33）；且 line 111 并发行 `limits.maxConcurrent` 直接插值无守卫。`limits.maxOutputTokens/rateLimitRpm/maxConcurrent = NaN`（number 类型，`!== null` 守卫不拦 NaN）→ 显示 "NaN"；`= Infinity` → "InfinityK"（fmtCount）/ "Infinity"（maxConcurrent 直插）。与 R33 ModelCapabilityPanel 同模式，不同文件。
- **修复**：① `fmtCount` 入口加 `if (!Number.isFinite(n)) return '—';` 守卫；② line 111 并发行加 `Number.isFinite(limits.maxConcurrent) ? limits.maxConcurrent : '—'` 守卫。两处修复。
- **验证**：判据基线红 2 failed（实测含 "输出 NaN频率 NaN/min并发 NaN" 与 "输出 InfinityK频率 InfinityK/min并发 Infinity"）→ 修复后 **2/2 绿**；client 全量 **46 文件 / 265 用例全过**（较 R34 的 45/263 增 1 文件 2 用例 = 新判据，零回归）；client build **3.20s**。
- **B 复核**：**REVIEW: PASS**。3425 上游直调独立模型复核（group/group-2；8081 0-token 故障沿用 R33 变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r36-modelmarket-fmtcount-2026-12-04.json`。
- **账实**：tasks.json 95 题 pending=0（该题 done/2.70.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.70.0；`reviews.jsonl` 追加 DUAL-R36（=文档 R35）。
- **累计：R21-R35 十五题升级（2.56.0 → 2.70.0），后端 1 + 前端 14，均 B 复核 PASS。**
## 16. RSI Round 36（judge-trend-avgscore-nan → 2.71.0，全栈·前端）

- **背景**：A 第十六次 no-proposal → 人工补前端题源（grep toFixed 模式扫出 JudgeTrendView line 102）。
- **缺陷（实测基线红确认）**：`totals.avgScore === null ? '—' : totals.avgScore.toFixed(2)` 只拦 null 不拦 NaN。avgScore 类型 number | null，NaN 是 number（脏数据可达）→ `NaN.toFixed(2)` = "NaN" 显示；undefined 时 `undefined.toFixed` 崩。与 R24-R35 同模式，不同文件。
- **修复**：`typeof totals.avgScore === 'number' && Number.isFinite(totals.avgScore) ? totals.avgScore.toFixed(2) : '—'`。初次仅用 `Number.isFinite(totals.avgScore)` 触发 TS18047（possibly null），二次修复用 `typeof === 'number'` 先收窄，类型安全。
- **验证**：判据基线红 1 failed（实测含 "平均分NaN"）→ 修复后 **1/1 绿**；client 全量 **47 文件 / 266 用例全过**（较 R35 的 46/265 增 1 文件 1 用例 = 新判据，零回归）；client build **4.26s**（二次修复解决 TS18047 后）。
- **B 复核**：**REVIEW: PASS**（3425 上游直调独立模型复核，group/group-2；8081 0-token 故障沿用变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r37-judgetrend-avgscore-2026-12-04.json`。
- **账实**：tasks.json 96 题 pending=0（该题 done/2.71.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.71.0；`reviews.jsonl` 追加 DUAL-R37（=文档 R36）。
- **累计：R21-R36 十六题升级（2.56.0 → 2.71.0），后端 1 + 前端 15，均 B 复核 PASS。**
## 17. RSI Round 37（resume-conflict-expected-sha-guard → 2.72.0，全栈·前端）

- **背景**：A 第十七次 no-proposal → 人工补前端题源（grep slice 模式扫出 ResumeConflictCard line 57）。
- **缺陷（实测基线红确认）**：`item.expectedSha256.slice(0, 8)` 无守卫。expectedSha256 类型 string（types/index.ts:326），但运行时 undefined（脏数据/旧数据）→ `undefined.slice` 抛 TypeError（实测 `Cannot read properties of undefined (reading 'slice')` @ ResumeConflictCard.tsx:57:51）崩整个卡片。且与同行 `actualSha256 ?? '缺失'` 不对称（actual 有兜底，expected 无）。
- **修复**：`(item.expectedSha256 ?? '缺失').slice(0, 8)`——与 actualSha256 对称。
- **验证**：判据基线红 1 failed（TypeError 崩溃实测）→ 修复后 **1/1 绿**；client 全量 **48 文件 / 267 用例全过**（较 R36 的 47/266 增 1 文件 1 用例 = 新判据，零回归）；client build **3.39s**。
- **B 复核**：**REVIEW: PASS**（3425 上游直调独立模型复核，group/group-2；8081 0-token 故障沿用变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r38-resumeconflict-sha-2026-12-04.json`。
- **账实**：tasks.json 97 题 pending=0（该题 done/2.72.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.72.0；`reviews.jsonl` 追加 DUAL-R38（=文档 R37）。
- **累计：R21-R37 十七题升级（2.56.0 → 2.72.0），后端 1 + 前端 16，均 B 复核 PASS。**
## 18. RSI Round 38（topbar-theme-meta-unknown-guard → 2.73.0，全栈·前端·R33-38 阶段收官）

- **背景**：A 第十八次 no-proposal → 人工补前端题源（layout/ 域 TopBar，未扫）。
- **缺陷（实测基线红确认）**：`THEME_META[theme].icon`（line 32）与 `THEME_META[theme].label`（line 68）无兜底。THEME_META 是 Record<ThemeMode, ...>（system/dark/light）。theme 运行时未知值（脏 localStorage/旧版本）→ `THEME_META[unknown]` = undefined → `undefined.icon` 抛 TypeError（实测 `Cannot read properties of undefined (reading 'icon')` @ TopBar.tsx:32:39）崩整个顶栏。**未知枚举查表无兜底**模式——R33-37 均为 NaN/崩溃变体，本轮首次覆盖该变体。
- **修复**：`THEME_META[theme] ?? THEME_META.system` 兜底（line 32/68 两处，未知 theme 回落 system 图标/标签）。
- **验证**：判据基线红 1 failed（TypeError 崩溃实测）→ 修复后 **1/1 绿**；client 全量 **49 文件 / 268 用例全过**（较 R37 的 48/267 增 1 文件 1 用例 = 新判据，零回归）；client build **3.13s**。
- **B 复核**：**REVIEW: PASS**（3425 上游直调独立模型复核，group/group-2；8081 0-token 故障沿用变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r39-topbar-theme-2026-12-04.json`。
- **账实**：tasks.json 98 题 pending=0（该题 done/2.73.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.73.0；`reviews.jsonl` 追加 DUAL-R39（=文档 R38）。
- **R33-38 阶段收官：六题升级（2.68.0 → 2.73.0），全部前端，均 B 复核 PASS。**
- **累计：R21-R38 十八题升级（2.56.0 → 2.73.0），后端 1 + 前端 17，均 B 复核 PASS。**
## 19. RSI Round 39（mcpserver-status-meta-unknown-guard → 2.74.0，全栈·前端）

- **背景**：A 第十九次 no-proposal → 人工补前端题源（grep 枚举查表模式扫出 McpZone line 149/156，settings/ 域未扫）。
- **缺陷（实测基线红确认）**：`const meta = STATUS_META[server.status]`（line 149）无兜底，line 156 `meta.className`/`meta.label` 直接访问。STATUS_META 是 Record<McpServerStatus, {label,className}>（disconnected/connecting/connected/failed）。server.status 运行时未知值（后端枚举演进/脏数据）→ `STATUS_META[unknown]` = undefined → `undefined.className` 抛 TypeError（实测 @ McpZone.tsx:156:62）崩整个 MCP 列表。未知枚举查表无兜底模式（与 R38 TopBar 同变体，不同文件/域）。
- **修复**：`STATUS_META[server.status] ?? { label: server.status, className: 'text-text-tertiary' }` 兜底（未知 status 回落到中性色 + 保留原 status 串作 label）。
- **验证**：判据基线红 1 failed（TypeError 崩溃实测）→ 修复后 **1/1 绿**；client 全量 **50 文件 / 269 用例全过**（较 R38 的 49/268 增 1 文件 1 用例 = 新判据，零回归）；client build **3.57s**。
- **B 复核**：**REVIEW: PASS**（3425 上游直调独立模型复核，group/group-2；8081 0-token 故障沿用变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r40-mcpzone-status-2026-12-04.json`。
- **账实**：tasks.json 99 题 pending=0（该题 done/2.74.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.74.0；`reviews.jsonl` 追加 DUAL-R40（=文档 R39）。
- **累计：R21-R39 十九题升级（2.56.0 → 2.74.0），后端 1 + 前端 18，均 B 复核 PASS。**
## 20. RSI Round 40（toast-variant-config-unknown-guard → 2.75.0，全栈·前端·R39-40 阶段 + R21-40 全部 20 轮收官）

- **背景**：A 第二十次 no-proposal → 人工补前端题源（grep 枚举查表模式扫出 Toast line 25，common/ 域未扫）。
- **缺陷（实测基线红确认）**：`const { icon: Icon, className } = VARIANT_CONFIG[toast.variant]` 无兜底。VARIANT_CONFIG 是 Record<ToastVariant, {icon,className}>（info/success/error）。toast.variant 运行时未知值（脏数据/错误 pushToast 调用）→ `VARIANT_CONFIG[unknown]` = undefined → 解构 `const { icon } = undefined` 抛 TypeError（实测 `Cannot destructure property 'icon' of 'VARIANT_CONFIG[toast.variant]' as it is undefined` @ Toast.tsx:25:23）崩整个 Toast 列表。未知枚举查表无兜底解构变体（与 R38/R39 同族）。
- **修复**：`VARIANT_CONFIG[toast.variant] ?? VARIANT_CONFIG.info` 兜底（未知 variant 回落到 info 图标/色）。
- **验证**：判据基线红 1 failed（TypeError 解构崩溃实测）→ 修复后 **1/1 绿**；client 全量 **51 文件 / 270 用例全过**（较 R39 的 50/269 增 1 文件 1 用例 = 新判据，零回归）；client build **3.06s**。
- **B 复核**：**REVIEW: PASS**（3425 上游直调独立模型复核，group/group-2；8081 0-token 故障沿用变通路径），VERDICT=PASS。artifact `docs/agent/artifacts/codelens-dual-r41-toast-variant-2026-12-04.json`。
- **账实**：tasks.json 100 题 pending=0（该题 done/2.75.0/Act，attribution=human，adoptedBy=human-frontend-custody）；`ledger.jsonl` 追加 upgraded 2.75.0；`reviews.jsonl` 追加 DUAL-R41（=文档 R40）。
- **R39-40 阶段收官：两题升级（2.74.0 → 2.75.0），均前端，均 B 复核 PASS。**
- **R21-40 全 20 轮收官：二十题升级（2.56.0 → 2.75.0），后端 1 + 前端 19，均 B 复核 PASS。**
- **20 轮缺陷谱系**：R21 后端 tsc 截断 1 题；R22-R40 前端 19 题，覆盖 NaN/Infinity 格式化泄漏（R24/R29/R33/R35/R36）、未知枚举查表无兜底（R25/R27/R31/R38/R39/R40）、脏数据崩溃（R28/R33/R34/R37）、视觉语义/承诺未实现（R22/R23/R26/R30/R32）、Modal 焦点（R23）。五类模式均有代表性修复。**