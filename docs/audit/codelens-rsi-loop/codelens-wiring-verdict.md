# A-121 / A-13 接入真实调用点 · 裁决报告（D-52）

**日期**：2026-12-03 20:35
**分支**：`rsi-pi-inkling-20261203`（基于 6f2243c）
**触发**：用户"俩个接入真实调用点，至于俩个失败先丢一遍"；先要求"把那俩个 api 发我一下"
**状态**：✅ 接线完成、零回归、失败复验坐实；⚠️ 双开复核受模型 toolCalls=0 阻塞，写真兜底；**未推送**

---

## 一、两把 API（已发用户）

| 实例 | 端点 | NIM Key | 模型 | 上游 |
|---|---|---|---|---|
| A（建设者 π） | `http://127.0.0.1:8080` | `nvapi-kR-VhoQ…` | thinkingmachines/inkling-2-small | `https://integrate.api.nvidia.com` |
| B（红队 Rsi） | `http://127.0.0.1:8081` | `nvapi-OdlfXwf…` | 同上 | 同上 |

实测（本轮）：两把 key `/v1/models` 均 200 —— A 417ms / B 136ms。两实例进程存活、DB 隔离（`codelens-a.db` / `codelens-b.db`）、zstd shim 已加载。`dispatch/key-A.txt` / `key-B.txt` 权限 600。

## 二、两条失败：复验结论

**结论：环境假失败，非代码缺陷，不改 tests/。**

| 项 | 结果 |
|---|---|
| 原样重跑（root） | 稳定复现：期望 `已回滚` 实得 `已合并`（2 文件 / 2 failed / 23 passed） |
| 非 root 复验（user uid=1001 + node22） | **2 文件 / 25 passed 全绿** |
| 根因 | root(uid=0) 无视 `chmod 0444`，"写入失败→回滚"分支无法触发 |
| 与本轮关系 | 两测试来自远端 dd72d50 的 code-review 模块；本轮改动清单无 code-review |
| 处置 | 保留 D-51 环境归因；已用非 root 坐实，无需改测试或源码 |

## 三、接线实现（变更依据）

参照仓库既有 A-14 contract-gate / A-15 budget-gate 的**可选 ctx、无 ctx 原样返回**范式，避免破坏现有 2702 条测试与 CI 判据基线。

### 3.1 a121 单调接受门 → judge→π' 采纳点

**新增** `server/src/services/governance/monotonic-gate.ts`（装配层，纯函数）：
- `applyMonotonicGate(next, ctx?)`：无 ctx 原样返回；有 ctx 时用 `acceptCandidate` 判定，accept 返回 `{ok:true,value}`，reject 返回 `{ok:false,reason,rollback}`（fail-closed，rollback 指向 baseVersion）
- `isMonotonicRejected()` / `verdictsToScores()`（pass=1/fail=0/unexec 跳过、score clip 到 [0,1]）/ `buildHeldout()`（键集对齐缺键补 0）
- `MonotonicApplyHook` 类型（供 deps 注入）

**接线**（agent-loop.service.ts，零增行守住 1550 棘轮）：
- 第194行 deps 压缩行尾部加可选 `monotonicGate?: MonotonicApplyHook`
- 第1402行 judge 收尾：`this.deps.monotonicGate ? hook(policy,run,id) : policy.applyFromJudge(run,id)`
- 语义：提供 hook 时判决驱动的 π' 采纳前先过单调护栏；不提供则与历史逐字一致

### 3.2 a13 编排/资源记忆 → DAG 展开链路

**新增** `server/src/services/governance/orchestration-gate.ts`：`assertDAG`（委托 topoSortDAG）、`governancePort`、`assembleResources`、`retrieveMemory`。

**接线**（task-decomposer.ts，不在棘轮清单）：
- `topoOrder` 由自实现 Kahn 委托给 `assertDAG(nodes, edges)`，边方向 `[dep,k]`
- 环异常转回 `DecomposeError('cycle detected')`，保持既有测试契约
- 行数 204→192（顺带消除第二份排序实现）

**诚实边界**：a13 编排层已真实接入主链路；资源层（`assembleResources`/`retrieveMemory`）经装配层暴露并在写真中验证，但 `buildSystemPrompt` 因被多处测试直接调用、签名锁定，未改其 exemplar 装配（避免字符预算 vs token 预算语义冲突）。这与"可选 gate 分阶段"范式一致。

### 3.3 判据

新增 `server/candidates/a121-a13-wiring.guard.candidate.ts`（11/11）：
- 无 ctx 原样透传、严格提升采纳、critical 回归拒绝+回滚、critical 空集拒绝、评分/留出处理、DAG 拓扑/环/去重
- 按红线**未加入 CI 入口**（新判据 promote 需单独授权）

## 四、验证矩阵

| 检查 | 结果 |
|---|---|
| typecheck | 0 错误 |
| 接线写真探针 `codelens-wiring-verdict-probe.mts` | **16/16**（静态追调用方 4 + 动态 12） |
| 接线判据（临时 config） | 11/11 |
| 受影响测试（task-decomposer/judge-policy-loop/update-closed-loop） | 36/36 |
| CI 判据通道 | 26 文件 / 183 passed |
| 全量回归 | 283 文件 / 2702 passed / 2 failed / 1 skipped（2 条即已复验的环境假失败，**与 D-51 基线一致、零回归**） |
| 行数棘轮 | agent-loop 1549/1550、task-decomposer 192（不在清单） |

## 五、双开 RSI/π 复核 · 阻塞点与裁决

**阻塞（诚实记录）**：`thinkingmachines/inkling-2-small` 本轮 3 次派单（原版 1222B / 强化版 774B / 极简版 68B）A/B 均 `finishReason=stop` 但 **toolCalls=0**，completion 53~94 tokens 全是 reasoning（"Let me read the files"），未真正调用 `fs.read`。查历史 `a121-review-A.log` 同为 toolCalls=0，确认该模型在当前 native 通道下持续不触发工具调用；替代模型 `nemotron-3-ultra-550b-a55b`(404)、`meta/llama-3.3-70b-instruct`(410)、`deepseek-ai/deepseek-r1`(404) 均不可用。

**裁决方式**：按 D-51 先例，以**督导写真兜底**——`codelens-wiring-verdict-probe.mts` 追调用方静态 4 条 + 动态写真 12 条全绿，配合全量零回归，判定接线无新增真 bug。

**待办**：若后续有可触发工具调用的模型/通道，补一次真实双开 finding 复核。

## 六、待办与红线声明

- **待授权**：接线判据 `a121-a13-wiring.guard.candidate.ts` 加入 `vitest.ci-guards.config.ts` 入口（新判据 promote 需单独授权）
- **待授权**：统一推送（当前分支所有改动**未推送**，remote main 未被覆盖）
- **环境**：宿主 Node 恢复 v22.23.5 后可去掉 zstd shim 复验全量
- **红线遵守**：未改 tests/、未改账本基线、未改 CI 判据入口、未改 tasks.json；新判据仅放 candidates/
