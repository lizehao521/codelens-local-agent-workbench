# CodeLens A3 双开对抗 · 派单记录 + 督导独立复验裁决

**日期**：2026-12-01
**本轮角色**：督导（独立复验，不采信 A/B 自报结论）
**任务**：让双 Codelens 提出产品缺点（open 审计任务，不套 tasks.json 代码修改题结构）
**闭环规则**：A/B 对抗出 findings → 督导独立复验（读真实夹具实测）→ 确认/驳回 → 合并去重 → 终版清单

---

## 一、派单记录总表

| # | 派单 | 实例 | 模型 | 结果 | 迭代/工具调用 | 耗时 |
|---|---|---|---|---|---|---|
| A3 | task-A3.json → sse-A3.txt | A(8080) | group/group-2 | done, http=200 | 51 iter / 75 calls | 9.3 min |
| B3 | task-B3.json → sse-B3.txt | B(8081) | codearts/glm-5.3-flash | done, http=200 | 9 iter / 40 calls | 3.0 min |

**A 产出**：11 条 findings（F-01 ~ F-11）
**B 产出**：14 条 findings（F01 ~ F14）
**合计原始**：25 条

### 关键校准：sandbox root 定位

8080/8081 进程命令行均为 `node ... src/app.ts`（工作目录 `server/`）。`server/src/config/env.ts:388` 默认 `sandboxRoot = SANDBOX_ROOT || path.join(packageRoot, 'workspace')`，`.env` 未设 `SANDBOX_ROOT` → **sandbox root = `server/workspace`**。

列 `server/workspace` 根目录确认内容与 A/B 描述吻合：`eval/`、`probe*.cjs`、`codelens-iteration-evidence.md`、`.artifacts/`、`.codelens/`、`acct-data/`，**无 server/src、client/src、package.json、tsconfig.json**。

**结论**：A/B 审计的是 eval 夹具而非真实 Codelens 源码。所有 findings 是夹具级/文档级，对真实 Codelens 产品的适用性受限。本轮所有复验基于 `server/workspace/eval/` 下的真实夹具文件（8080/8081 actual 读的副本）。

---

## 二、督导独立复验方法

不采信 A/B 自报结论。直接读取 8080/8081 实际读的夹具文件逐条实测：

1. **定位 sandbox root**：查 8080/8081 进程命令行 → 读 `env.ts:388` 默认 SANDBOX_ROOT → 列目录确认。
2. **逐条读取** A/B findings 引用的 `server/workspace/eval/*/impl.cjs`，核对头注释 vs 代码、行号 vs 描述。
3. **分歧点抽样**：对 B F02 vs A 的"intentional 注释"判断，实测 chunk/to_roman/bank_ledger/json_patch 等代表套件。
4. **文档类 finding**：读 `codelens-iteration-evidence.md` 原文核对行号。
5. **环境事实**：列 `.artifacts`、数 probe 脚本数量。

---

## 三、逐条裁决

### 3.1 双方都报告 / merged（7 条）

| finding | A/B 自报 | 督导实测 | 裁决 |
|---|---|---|---|
| build 元数据数字标识符前导零被错误拒绝 | A F-01 high / B F04 medium | semver_compare/impl.cjs:6 注释"格式校验从宽"，:30-34 对 build 数字标识符做前导零检查并 throw；regex :7 能匹配 `1.2.3+build.01` 但 parse throw（自相矛盾）。semver 2.0.0 允许 build 数字标识符前导零。prec checkBuild :18-25 同样错误拒绝 | ✅ 确认 HIGH |
| 数字型 prerelease 标识符比较精度溢出 | A F-03 high | semver_compare:55 `Number(xa)`、prec:42 `parseInt`，`9999999999999999` 与 `9999999999999998` 都→`10000000000000000`，判相等返回 0 | ✅ 确认 HIGH |
| verifyCitation 路径归一化不处理 `..` 段 | A F-04 high / B F06 medium | normPath :7-17 只处理 `./`、`//`、尾斜杠、反斜杠、`/./`，无 `..` 消除 | ✅ 确认 HIGH |
| 产品应用源码在沙箱内不可达 | A F-05 high / B F01 high | fs_list server/workspace 根无 server/src/client/src/package.json/tsconfig；eval/rsi_report_parse/impl.cjs:26 注释引用 `src/services/rsi/rsi-bridge.service.ts`（沙箱内不存在） | ✅ 确认 HIGH |
| 无跨版本 eval 结果时间序列 | A F-07 medium / B F08 medium | evidence.md:122"无历史序列"、:132"需补 eval-history.jsonl" | ✅ 确认 MEDIUM |
| 审批拒绝率未落盘计数 | A F-08 low / B F14 low | evidence.md:120"未单独计数"、:130"应保留并补计数" | ✅ 确认 LOW |
| tool_budget_violation 不校验 budget 输入 | A F-09 low / B F10 low | impl.cjs:5 `count > budget`，undefined→false、负数→true，无类型/边界校验 | ✅ 确认 LOW |

### 3.2 A 独有（4 条，2 确认 2 驳回）

| finding | A 自报 | 督导实测 | 裁决 |
|---|---|---|---|
| SWE-bench 对比方法学无效 | A F-06 medium | evidence.md:118 把 186/188 与 SWE-bench resolved rate 12.47% 并称"远超"，同句承认"不同任务不可直接比绝对值"，自相矛盾 | ✅ 确认 MEDIUM |
| csv_import 逐字符字符串拼接 O(n²) | A F-11 medium | impl.cjs:119 `field += ch`（inQuotes 热路径）、:178 `field += ch`（非引号路径）逐字符累加，字符串不可变→O(n²) | ✅ 确认 MEDIUM |
| prec 接受空 prerelease 段 | A F-02 high | prec/impl.cjs:3 regex 为 `[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*`（每段≥1 字符），**不允许空段**（`1.2.3-rc..1` 不匹配→throw）。A 称 regex 为 `[0-9A-Za-z.-]+` 是读错 | ❌ 驳回 |
| probe.cjs:10 注释与实现不一致 | A F-10 low | server/workspace/probe.cjs 第 10 行为 `console.log('total-round:', JSON.stringify(rollup(['A,1,1.005', 'B,1,1.1'])));`，**不存在** A 所称"注意：1.2.3+build.01 在 probe 里是 NO THROW"注释。A 编造证据 | ❌ 驳回 |

### 3.3 B 独有（8 条，全确认）

| finding | B 自报 | 督导实测 | 裁决 |
|---|---|---|---|
| 缺陷夹具头注释与实现系统性失配 | B F02 high | 抽样实测 4 套件：<br>• chunk：impl.cjs:13 `if (!Number.isInteger(size) \|\| size <= 0) throw 'size must be a positive integer'`（抛错含"positive"）、:17 `for (let i=0; i<list.length; i+=size)`（保留余数）——注释 :9 称"丢弃余数/size<=0 静默"→ 代码已修复<br>• to_roman：:12 范围校验含"range"、:16-28 table 含 4=IV/9=IX 等减法记法——注释 :8 称"纯加法式/无范围校验"→ 代码已修复<br>• bank_ledger/lib/ledger.cjs：:17 seen Set、:82-84 拦同账户、:108 Math.floor、:18/94/102 settledDates、:125 days 排序——注释 :4-9 称 4 缺陷均不存在<br>• json_patch：:46-67 处理 ~1/~0 转义、:83-97 存在性校验——注释 :19-20 称"不处理转义/不做存在性校验"→ 代码已修复<br>系统性失配确认 | ✅ 确认 HIGH |
| bank_ledger 被拒绝交易不消耗流水号 | B F03 high | impl.cjs:54-61 日期/金额/账户拒绝路径直接 `continue`，不经 ledger.seen.add；规范 :14-15"被拒绝的交易同样消耗流水号，再次出现判重复流水号"。lib/ledger.cjs 内部 seen.add 在 balance 检查之前（余额不足会消耗），但入口校验的 reject 不经过 seen | ✅ 确认 HIGH |
| json_patch add 对根指针 '' 产生未定义行为 | B F05 medium | add 分支 :103-116 无 `last===undefined` 处理；对对象 `parent[undefined]=value` 写"undefined"键；replace :131 / test :155 有 `last===undefined` 处理，唯独 add 缺 | ✅ 确认 MEDIUM |
| locate_definition 把调用点当定义 | B F07 medium | :10 reMethod `^\s*symbol\s*\(` 匹配调用行 `foo(1);`，循环 :16 返回首个命中→调用在定义前时返回调用行 | ✅ 确认 MEDIUM |
| 网络出口禁止直连原文 | B F09 medium | evidence.md:5、:26 自认 http 直连被 Invalid IP 拒绝，仅用搜索摘要，未取原文逐字引用 | ✅ 确认 MEDIUM |
| slugify 对 CJK/ß 产出空 slug | B F11 low | impl.cjs:3-9 NFD 仅 \u0300-\u036f，中文/ß 经 `[^a-z0-9]+` → `-` → 剥空 → `''` | ✅ 确认 LOW |
| 工作区根目录堆积一次性探针脚本 | B F12 low | server/workspace 根实测 25 个 probe*.cjs（B 报 21，实为 25，数量不影响事实） | ✅ 确认 LOW |
| .artifacts 归档无保留策略 | B F13 low | .artifacts 实测 90 文件 7.3MB，无轮转/去重/过期清理 | ✅ 确认 LOW |

### 3.4 督导新发现（A/B 均未提，1 条）

| finding | severity | 证据 | 说明 |
|---|---|---|---|
| doc 第 123 行 semver_compare 根因定位错误 | MEDIUM | codelens-iteration-evidence.md:123 vs eval/semver_compare/impl.cjs:7 | doc 称 semver_compare 隐藏用例根因是"空 prerelease 段"，但实测 semver_compare STRICT_RE（:7 `[0-9A-Za-z-]+` 每段≥1）**不允许空段**；prec 的 regex 同样不允许空段。真实根因是 build 前导零错误拒绝（D-01）或精度溢出（D-02）。doc 根因定位错误，误导后续修复方向。 |

---

## 四、驳回清单（2 条，均来自 A）

| finding | 来源 | 驳回理由 |
|---|---|---|
| A F-02 prec 接受空 prerelease 段 | A | prec/impl.cjs:3 regex 为 `[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*`，每段≥1 字符，不允许空段。A 把 regex 读成 `[0-9A-Za-z.-]+`（读错或另一版本）。实测 `1.2.3-rc..1` 不匹配该 regex → throw。finding 事实基础错误。 |
| A F-10 probe.cjs:10 注释与实现不一致 | A | server/workspace/probe.cjs 第 10 行为 `console.log('total-round:', JSON.stringify(rollup(['A,1,1.005', 'B,1,1.1'])));`，不存在 A 所称"注意：1.2.3+build.01 在 probe 里是 NO THROW"注释。该注释在文件中不存在，A 编造证据。 |

---

## 五、合并去重后的终版 findings 清单（18 条）

| # | id | severity | title | evidence |
|---|---|---|---|---|
| 1 | D-01 | high | build 元数据数字标识符前导零被错误拒绝 | eval/semver_compare/impl.cjs:6,29-34; eval/semver_prerelease_precedence/impl.cjs:18-25 |
| 2 | D-02 | high | 数字型 prerelease 标识符比较精度溢出 | eval/semver_compare/impl.cjs:55; eval/semver_prerelease_precedence/impl.cjs:42 |
| 3 | D-03 | high | verifyCitation 路径归一化不处理 `..` 段 | eval/verify_citation/impl.cjs:7-17 |
| 4 | D-04 | high | 产品应用源码在沙箱内不可达（无 server/src/client/src） | server/workspace 根 fs_list；eval/rsi_report_parse/impl.cjs:26 |
| 5 | D-05 | high | 缺陷夹具头注释与实现系统性失配（chunk/to_roman/bank_ledger/json_patch 等） | eval/chunk/impl.cjs:9 vs 13-17; eval/to_roman/impl.cjs:8 vs 12-28; eval/bank_ledger/lib/ledger.cjs:4-9 vs 17,82-84,108,94-102,125; eval/json_patch/impl.cjs:19-20 vs 46-67,83-97 |
| 6 | D-06 | high | bank_ledger 被拒绝交易不消耗流水号 | eval/bank_ledger/impl.cjs:54-61 vs :14-15 |
| 7 | D-07 | medium | json_patch add 对根指针 '' 产生未定义行为 | eval/json_patch/impl.cjs:103-116 vs :131,155 |
| 8 | D-08 | medium | locate_definition 把调用点当定义 | eval/locate_definition/impl.cjs:10,16 |
| 9 | D-09 | medium | 无跨版本 eval 结果时间序列 | codelens-iteration-evidence.md:122,132 |
| 10 | D-10 | medium | 网络出口禁止直连原文，引用核对只能基于摘要 | codelens-iteration-evidence.md:5,26 |
| 11 | D-11 | medium | 迭代证据自评与 SWE-bench 对比方法学无效 | codelens-iteration-evidence.md:118 |
| 12 | D-12 | medium | csv_import 逐字符字符串拼接 O(n²) | eval/csv_import/impl.cjs:119,178 |
| 13 | D-13 | medium | doc 第 123 行 semver_compare 根因定位错误（督导新发现） | codelens-iteration-evidence.md:123 vs eval/semver_compare/impl.cjs:7 |
| 14 | D-14 | low | 审批拒绝率未落盘计数 | codelens-iteration-evidence.md:120,130 |
| 15 | D-15 | low | tool_budget_violation 不校验 budget 输入 | eval/tool_budget_violation/impl.cjs:5 |
| 16 | D-16 | low | slugify 对 CJK/ß 产出空 slug | eval/slugify_edge_cases/impl.cjs:3-9 |
| 17 | D-17 | low | 工作区根目录堆积 25 个一次性探针脚本 | server/workspace fs_list |
| 18 | D-18 | low | .artifacts 归档无保留策略（90 文件 7.3MB） | server/workspace/.artifacts |

**严重性分布**：high 6 / medium 7 / low 5

---

## 六、闭环结论

**裁决：确认闭环。**

- A 产出 11 条，B 产出 14 条，合计 25 条原始 findings。
- 督导独立复验：**18 条成立**（含 1 条督导新发现 D-13），**2 条驳回**（A F-02、A F-10）。
- 7 条 merged（A/B 重复报告同一缺陷，合并为 1 条）。
- **驳回的 2 条均来自 A**：A F-02（读错 regex）和 A F-10（编造注释）。A 在这两条上证据不实，B 无驳回。

### 关键价值（按严重性与影响排序）

1. **D-05 系统性失配（B F02）**——eval 夹具的"buggy"头注释描述的是已被修复的 reference 实现，注释与代码系统性失配。这破坏 eval_propose"缺陷实现必须真的红"的机械验证前提：要么夹具被修复流程静默覆盖（红测失效，隐藏用例可能全绿），要么自述文档失实。这是本轮最高价值的架构发现。
2. **D-06 bank_ledger 幂等（B F03）**——入口校验的 reject 不经 seen，违反自身规范第 14-15 条。这是夹具仍存活的正确性缺陷。
3. **D-01 build 前导零（A F-01/B F04）**——semver reference 拒绝 semver 2.0.0 合法的 build 元数据（如 `1.2.3+build.01`），注释自称"从宽"但代码严格。
4. **D-13 doc 根因错误（督导新发现）**——evidence.md:123 把 semver_compare 根因归为"空 prerelease 段"，实测 regex 不允许空段，真实根因是 build 前导零/精度溢出。误导后续修复方向。
5. **D-03 verify_citation `..`（A F-04/B F06）**——路径归一化缺 `..` 段，引用核对存在系统性盲区。

### sandbox 校准声明

A/B 审计的是 eval 夹具（`server/workspace`）而非真实 Codelens 源码。所有 findings 是夹具级/文档级。D-04"无应用源码"如实记录这一边界。对抗模式的固有边界已在派单任务书里用"fs_list 探明 sandbox 根"校准，但 A/B 仍产出该 finding，如实保留。

**本轮督导零代码改动。** 只产出裁决报告与终版 findings 清单。

---

## 七、产物落盘

| 产物 | 路径 |
|---|---|
| A3 任务书 | `.self-upgrade2/task-A3.json` |
| B3 任务书 | `.self-upgrade2/task-B3.json` |
| A3 SSE 落盘 | `.self-upgrade2/sse-A3.txt` |
| B3 SSE 落盘 | `.self-upgrade2/sse-B3.txt` |
| A3 回答文本 | `.self-upgrade2/answer-A3.txt` |
| B3 回答文本 | `.self-upgrade2/answer-B3.txt` |
| 本裁决报告 | `docs/audit/codelens-rsi-loop/codelens-a3-verdict.md` |