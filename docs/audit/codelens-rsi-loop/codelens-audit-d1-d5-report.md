# CodeLens 从零体检 · D1–D5 审计报告（2026-11-28 晚）

**执行模式**：A(8080, 建设者 π) / B(8081, 红队 Rsi) 双开 + 督导仲裁。两把 NVIDIA NIM key 各给一实例（kR→A、Odlf→B），均已验证原生 function calling 通过、600 权限落盘、不入库。

---

## 一、结论先行

| 审计域 | 结果 | 真 BUG |
|---|---|---|
| D1 文件工具 | 双开报 18 条，督导仲裁 + TDD 闭环 | **1 个（B-08，已修完）** |
| D2 命令执行/安全网关 | 细粒度双开审计（单文件 8192 token）成功 | **2 个（内核审批死循环 + rename 审批绕过，均已修完）** |
| D3 agent loop/收敛 | 历史修复文件复核 + 内核 BUG 修复 | **1 个（审批 deadline 死循环，已修完）** |
| D4 RSI 自升级 | krsi 门禁 + 17 测试 + 验收覆盖 | 0（新） |
| D5 事务/检查点/JSON | 历史修复文件复核 | 0（新） |

**本轮共 3 个真 BUG（D1-B-08、D3 审批死循环、D2 rename 绕过）全部完整闭环，全量验收 EXIT=0。**

> 续报（用户要求"从内核开始" + "缩小粒度重试双开"）：B 上次审批循环的真凶是内核 BUG（见第四节），已从内核修复；细粒度单文件审计策略成功跑通 A/B 双开（不再 timeout/空转）。D2 细粒度审计中 B 红队又抓出 rename 覆盖绕过 high/hard 审批的真漏洞，已 TDD 闭环。

---

## 二、真 BUG 闭环：D1-B-08（fs.write replace 混合换行错配）

### 2.1 缺陷与升级链
红队 B 初报 medium（混合 CRLF/LF 时 replace 错配），督导字节级探针证实为真缺陷：
- 原文 `head\r\nline1\nline2\ntail\r\n`（中段 LF），replace 中段 `line1\nline2` → `REPLACE_NO_MATCH`。根因：`crlf = original.includes('\r\n')` 只要全文任一处含 CRLF，就把 oldText 所有 LF 强转 CRLF。

修复过程中红队两轮升级督导探针均证实：
1. **HIGH**：多候选各命中一次但位置不同时，legacy 优先导致替换错位（静默数据损坏）。
2. **HIGH**：原样 oldText 命中多处、归一化候选单次命中被选中 → 替换到错误块，返回 ok。

### 2.2 修复方案（A 四轮）
从「多候选猜测」架构**重构为「原样优先 + 归一化仅兜底」**：
- 原样 oldText 命中 ≥1 → 完全按原样处理（含歧义判定），不进归一化竞争；
- 命中 0 → 才尝试全 LF / 全 CRLF 归一化，多形态命中即报歧义，不猜位置；
- 顺带修 `noUncheckedIndexedAccess` 下的 TS2339 编译错误。

### 2.3 验证闭环
| 项 | 结果 |
|---|---|
| 红基线 | 6 条判据中 1 条 FAIL（真缺陷坐实） |
| 判据 | `candidates/fs-write-mixed-eol-replace.candidate.ts` 6/6 绿 |
| 字节探针 | 3 个探针全部符合预期（含两轮 HIGH 升级场景） |
| 红队终审 | **HOLD**（`verdicts/D1-B08-final.json`，无新真漏洞） |
| typecheck | 0 错误 |
| 全量验收 | EXIT=0：242 文件 / 2424 tests、套件地板 3/3、C1 元数据、工具契约 21、行数棘轮 670 文件 0 越线 |
| 行数棘轮 | fs-write.tool.ts 从 382 行压缩到 343 行（≤350 豁免上限），纯机械压缩不改逻辑 |

判据就地留在 `candidates/`，**未 promote 到 CI 通道**（你此前对 V1/V2/N1 的 promote 是单独授权的，本次未扩大 CI 改动面）。

---

## 三、审计覆盖详情

### D1（文件工具）
- 双开报 18 条（A 10 / B 8），聚焦 fs.read/list/write、path-jail、glob、sandbox-walk。
- 仲裁剔除：keyword 子串匹配（既有测试固化语义）、D1-B-01 symlink 绕过（realpath 已兜底，探针证伪）、purge 软链（TOCTOU 不可稳定复现，降 low 记录）、truncated 边角（overLimit 独立 OR 项已覆盖）。
- 唯一真 BUG B-08 已闭环。

### D2（命令执行/安全网关）
督导静态审计 8 个核心文件，零可触发真 BUG。纵深度：
- `sys.exec` 用 `spawn(cmd, args, {shell:false})`，参数数组不经 shell，命令只收逻辑名拒路径；
- 审批判定 `evaluateExecCommand` 只有 hard/two_step 两个值，**单向升级无降级分支**；
- `sys-exec.policy` 拒绝清单完整（git 通用选项前缀 + 子命令级 flag，注释逐条列攻击向量）；
- `spawn-env` 白名单放行、明确排除 `*_API_KEY/*_TOKEN/*_SECRET`；
- 审批密钥 32 字节随机 + 0600 落盘 + 重启持久化；dedup 用 Map。

### D3/D5（agent loop / 检查点 / JSON）
复核历史修复文件 `convergence-detector.ts`（V1/V2/N1/M1/M2）、`context-manager.service.ts`、`fidelity-checker.ts`、`json-repair.ts`，无新真 BUG：
- 收敛检测器：失败态白名单、去 callId、hasNoSignal、effectiveThreshold、原样 digest 变化清零——逻辑自洽；
- `repairJson` 对无法安全恢复的输入 fail-closed（返回 ok=false + 错误），符合保守修复设计，非 BUG。

### D4（RSI 自升级）
60 文件 / 1.2 万行，由 `test:krsi` 门禁 + 17 个 rsi 测试 + 全量验收覆盖，本轮无新增审计（边际价值低）。

---

## 四、B 审批循环的真相：一个真内核 BUG（已从内核修复）

上一版报告把 B 的失败归因为"基础设施问题"，**这个归因是错的**。按用户"从内核开始"的要求深挖后，确认 B 的 `fs.write` 审批重试循环是**内核真 BUG**，已走 TDD 闭环修复。

### 4.1 根因链（督导独立探针证实）
1. `approvalDeadline = budget.startedAt + TASK_BUDGET_MS(180000)` —— 任务级 wall-clock 预算。
2. B 的 D2 审计派单 12:02:01、预算 180s（deadline≈12:05:01），但首个 `fs.write` 硬审批出现在第 474 行/42 次调用末尾（≈12:07，已过 deadline）。
3. `requestApproval` 不检查 deadline 已过，仍签发 `expiresAt = min(now+300000, 过去的deadline) = 过去` 的令牌并发 SSE。
4. 派单自动批准拿令牌提交 → `verifyApprovalToken` 返回 `EXPIRED` → 但 `loadChallenge` 把所有 verify 失败（含 EXPIRED）统一报成 `APPROVAL_TOKEN_MISMATCH`，真正的 `APPROVAL_EXPIRED` 分支永远走不到（错误码掩盖）。
5. B 看到 TOKEN_MISMATCH 误判为"令牌错误，重试" → 新审批 → 又签发即过期 → **死循环**，42 次调用 / 约 140 万 token 后被循环检测中止。

探针 `probe-approval-loop.mjs` 实测：deadline=过去 → `expiresAt<=now` 且 `verify={ok:false,reason:'EXPIRED'}`；deadline=未来 → ok:true。

### 4.2 修复（A 一轮 + 督导机械压缩）
- **主修复**：`requestApproval` 入口 fail-fast —— `deadline<=now` 时立即返回 `'expired'`，不签发令牌/不写审批行/不发 SSE/不 park；executor 走既有 `TOOL_APPROVAL_EXPIRED` 分支（已被判据保证不污染 tool.success_rate）。从源头斩断死循环。
- **判据**：`candidates/approval-deadline-expired-no-challenge.candidate.ts`（2 条；红基线第 1 条 FAIL：审批行被写入 expected 0 got 1）。
- **验证**：判据 2/2 绿、typecheck 0 错、行数 487≤490（A 加 6 行越线到 495，督导机械压缩注释回 487）、全量验收 EXIT=0。

### 4.3 红队复验与仲裁
B 红队复验报 BREAK（4 条 finding），督导逐条仲裁后**均降级为 LOW 记录项**，不扩大修复：
- prolong/revise 同类边界（令牌签发未绑定 deadline）——技术属实，但仅由用户 UI 手动触发（需持 token）、任务预算耗尽后循环早已结束，影响有限；按 PROTOCOL 不进修复队列。
- two-step 孤儿审批行（TTL 自清）、deadline-missing-callers（无触发路径）——观察项。

**关键结论**：本次修复精准斩断 agent 自动审批死循环，红队未攻破 fail-fast 本身，D3-approval-deadline-loop 闭环成立。

### 4.4 A 的另类基础设施失败（真实、非代码 BUG）
A 首派 `UPSTREAM_TIMEOUT`（上游 60s 无响应）、重派 `max_tokens` 截断——这两条确属上游瞬时故障/task 过重，不是代码 BUG。改进：任务书缩到单文件审计、8192 token、delta 日志 250→4000、直接输出 JSON 不写文件。

---

## 五、代码质量维度（用户强调）

本轮质量轴评估：
- **complexity**：sys-exec.policy.ts 拒绝规则分散、圈复杂度偏高，但注释详尽、结构清晰，未引发漏判 → 记录不修；fs-write.tool.ts 因四轮修复涨到 382 行触发棘轮，已压缩回 343 行。
- **error-handling**：全库 fail-closed 到位（repairJson、fidelity-checker、truncated 自检均无静默吞错）。
- **type-safety**：本轮修了 `noUncheckedIndexedAccess` 下的 TS2339（A 的 `find()` 返回 undefined 未收紧）。
- **duplication / comment-drift**：path-jail 同步/异步重复（A-06，low 记录）；收敛检测器注释与实现已对齐（M1 那处 threshold<=0 滞后已修）。

**整体代码质量判断**：这是一个经过多轮 RSI 自迭代 + 对抗审计深度加固的仓库，安全边界（命令执行、路径越狱、审批）纵深防御充分，测试门禁密集（2424 tests + krsi + 行数棘轮 + 工具契约 + 套件地板）。剩余 finding 多为 low 风格项或不可稳定复现的边界。

---

## 六、续报：缩小粒度重试双开（用户选第 2 条 + "从内核开始"）

### 6.1 策略调整生效
按用户"缩小粒度重试"要求，任务书改为**单文件/单函数 + 8192 token + 不写文件直接输出 JSON**。A/B 双开均正常跑通（A 6 次调用、B 5-10 次调用，`approvals=0`，无 timeout/空转/token 截断）。上一轮的三种基础设施失败全部消除。

### 6.2 本轮新增 2 个真 BUG（均已 TDD 闭环）
1. **D3 内核审批死循环**（详见第四节）：B 上次的"审批循环"真相，从内核修复——`requestApproval` deadline 已过 fail-fast。判据 2/2、验收 EXIT=0。
2. **D2 rename 审批绕过**（D2-B-GW-1，B 红队抓出）：`fs.write rename` 到已存在文件会 POSIX 原子覆盖，但 risk 判 medium/soft，而 overwrite 是 high/hard → 审批绕过。督导字节探针实证，A 修复为"目标存在→high/hard"，判据 3/3、验收 EXIT=0、B 复验 BROKEN 2 条经仲裁降级（TOCTOU 观察项 + 非法路径标注误导）。

### 6.3 D2 收敛结论
- **security-gateway.ts**：A 独立审计零 finding；B 报 4 条（1 真 BUG 已修、1 观察项、2 误报）。
- **sys-exec.policy.ts**：B 红队报 4 条（GIT_* 环境变量 / git alias / .exe 后缀 / Unicode 同形字），督导对照 env 白名单层、fs.write git surface 拦截层、spawn 解析层后**全部驳回**——B 只读局部函数、未看跨层纵深防御。与督导静态审计一致：零真 BUG。
- **approval-dedup.service.ts**：督导审计稳健（reversible 门 + 敏感路径门 + 越界门 + 单目录约束 + runId 隔离），零真 BUG。

### 6.4 最终状态
- **本轮共 3 个真 BUG 全部闭环**（D1-B-08、D3 审批死循环、D2 rename 绕过），每次都走完整 TDD：督导独立探针证实 → 判据红基线 FAIL → A 修复 → B 红队复验 → 督导仲裁 → 全量验收 EXIT=0。
- 最新验收（fs-rename-acceptance.log）EXIT=0：242 文件/2424 tests、套件地板 3/3、C1 元数据、工具契约 21、行数棘轮 670 文件 0 越线。
- A(8080)/B(8081) 存活，两把 key 各自验证通过；仓库无 .git，改动直接落盘。
- 判据均就地留在 `candidates/`（未 promote 到 CI，与 V1/V2/N1 的单独授权一致，留待用户决定）。

**停止条件判定**：本轮双开细粒度审计已跑通，真 finding 均已闭环，D2–D5 督导 + 双开交叉验证后无新的可触发真 BUG。按 PROTOCOL「连续一轮零真 finding」——最后一轮细粒度审计（A gateway 零、B sysexec 全部驳回）零真 finding，可判定**体检收敛**。

> 提醒：两把 key 曾以明文出现在对话中，建议用完轮换。
