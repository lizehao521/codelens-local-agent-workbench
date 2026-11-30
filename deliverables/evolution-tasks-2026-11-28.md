# CodeLens 内核进化任务清单（2026-11-28 实跑取证）

> 用法：将本文件内容整体投喂给 CodeLens（作为任务消息或 RSI 派单任务书），由 CodeLens 自行按 RSI 闭环
> `π → Act → τ → Judge → r → Update → π'` 执行。每个任务均附真实缺陷证据、判据要点与验收命令。
> 变更域按 `docs/agent/CODELENS-MANUAL.md` §7.2：D1 可全自动，D2 首次需人批，D4 永不自动。

**证据来源**：本机 `server/data/codelens.db`（`agent_runs` / `messages` / `tool_calls`）、
`server/dist/app.js` 服务日志（2026-11-28 12:36–13:40 实跑读数）。

---

## 任务 1（P0）：context-compaction-retry — 压缩失败自动重试一次

### 缺陷
`context_full` 回退过于激进：九段式压缩摘要**一次性**生成失败（模型漏段或上游瞬断）就直接终止任务，
用户被迫新建会话重来。压缩失败是可恢复的偶发错误，不是不可逆故障。

### 证据（数据库实据，4 个 run）
| run_id | 会话 | 失败模式 |
|---|---|---|
| `7078bbf3-eb62-4683-a935-1ab38a4f193c` | a6a2e875 | 九段全缺（任务目标、关键决策、已执行工具及结果、用户偏好与约束、未解决问题、重要文件路径、错误与恢复、当前状态、下一步计划） |
| `0f95cb14-ec52-4e05-a3c3-521417aa8f45` | 5fb83ab1 | 缺「摘要生成失败」（summarize 调用抛错） |
| `a2f5ab9b-9691-41e8-8c5f-aeacf11ff9c3` | 1afac489 | 九段全缺 |
| `0cfa004e-9dd0-4b2a-8dce-e28948dc0b39` | 1afac489 | 九段全缺 |

旁证：`provider_capabilities` 表存在 `HTTP 502` 探测失败记录 → 上游瞬断在本机真实存在。

### 根因位置
- `server/src/services/agent/context-manager.service.ts:202-211`：`compact()` 中一次 `summarize` 失败（抛错或 fidelity 未过）即 `return { ok: false }`，无重试。
- `server/src/services/agent/agent-loop.service.ts:637-649`：`view.compactionFailed` 非空即 `finish('context_full')` 终止。

### 修复方向
`compact()` 失败后**带缺失反馈重试一次**，仍失败才 fail-closed（AC-09 契约不变）：
1. `fidelity-checker.ts` 的 `buildCompactionPrompt(missing?: string[])` 增加可选参数：附一行
   「上一次生成的摘要未通过完整性自检，缺少：{missing}。请严格按九段格式重新输出」。
2. `compact()` 内把「生成+自检」封装为单次尝试；失败（含 summarize 抛错）后以带 missing 的提示重试一次；
   双失败返回原 `{ ok: false, missing }`。

### 判据（增补于 `src/services/agent/context-manager.service.test.ts`，共 4 例，含 2 条反向断言）
1. 首次退化摘要 + 重试合规 → `compacted=true`，`summarize` 调用 **2 次**，重试指令 `toContain('缺少：')`。
2. 首次 `summarize` 抛 `HTTP 502` + 重试合规 → `compacted=true`（瞬断可恢复）。
3. **反向**：两次均退化 → `compacted=false`、`compactionFailed` 非空、`insertAt` 未被调用、`compaction_failed` notice 照发（AC-09 不变）。
4. **反向**：首次即合规 → `summarize` 调用 **1 次**（防「无条件全量重试」退化）。

### 变更域与文件
- D2：`server/src/services/agent/context-manager.service.ts`、`server/src/services/agent/fidelity-checker.ts`
- 判据（实现同目录）：`server/src/services/agent/context-manager.service.test.ts`
- 判据草稿暂存（派单前）：`server/candidates/context-compaction-retry.candidate.ts` + `context-compaction-retry.spec.json`

### 验收命令
```bash
cd server
npx vitest run src/services/agent/context-manager.service.test.ts src/services/agent/fidelity-checker.test.ts
npm run test:acceptance
```

### 回滚
纯逻辑改动，git 还原两文件即回滚；不涉及数据迁移。

---

## 任务 2（P1）：fs-write-json-escape-recovery — 工具参数解析失败的精准纠错回执

### 缺陷
模型发起 `fs_write` 时 `arguments` JSON 转义反复失败（多层 `\\n` 嵌套错乱），工具回执只回显原始参数
**前 200 字符** + 通用「常见问题」清单，模型无法定位错误位置，只能原样重试，形成失败循环。

### 证据
- 会话 `cc3139e6` 的 `messages` seq 205–210：模型连续 3+ 次对同一文件发起 `fs_write`，参数 JSON 解析全部失败。
- 工具回执原文：`工具调用失败：参数 JSON 解析失败。\n\n原始参数（前200字符）：...`
- 代价（run `4d21813c`，`report_json` 实据）：571 秒、122 次工具调用、`promptTokens=3207236`、
  `fileChangeCount=0`——全程零有效写入。

### 修复方向
参数解析失败回执升级为**可自纠**信息：
1. 给出 JSON 语法错误的**精确定位**（字符偏移/错误类别，如 "position 4123: invalid escape sequence '\x'"）。
2. 对超长 `content` 参数的失败，附改写建议：分段 `append` 模式、或先写小片段再拼接。
3. 保留现有「常见问题」清单，但置于定位信息之后。

### 判据（新增于 `src/tools/builtin/` 同目录测试或 `tests/self-upgrade/` 判据草案）
1. 注入含非法转义的长参数 → 回执包含**位置信息**（偏移或行号）与错误类别；`toContain('position')` 类断言。
2. **反向**：合法 JSON 长参数 → 回执不含"解析失败"且写入成功。
3. **反向**：原始参数回显仍受 200 字符上限约束（不得整段回显 → 防日志体积爆炸/密钥泄漏面扩大）。

### 变更域与文件
- D1：`server/src/tools/builtin/fs-write.tool.ts`（参数解析错误路径）
- 观察渲染：`server/src/services/tools/observation-render.ts`（如涉及回执组装）

### 验收命令
```bash
cd server
npx vitest run src/tools/builtin/fs-write.tool.test.ts   # 若文件名不同，按实际
npm run test:acceptance
```

### 回滚
仅改动错误分支回执文案与诊断字段，正常写入路径不受影响，git 还原即回滚。

---

## 任务 3（P2）：checkpoint-disabled-noise — 未启用快照时的日志刷屏与乱码

### 缺陷
`CHECKPOINT_ENABLED` 未开启时，**每一轮工具执行**都打印一条
`[checkpoint] 快照捕获失败，继续执行本轮工具? CHECKPOINT_ENABLED 未开启`（中文乱码，实测一轮 run 出现上百次），
淹没真实信号（本轮排障时 571 秒日志里绝大多数是该行）。

### 证据
服务日志 `sh_220712fd90013BIaXoAvp0WN31.out`：每轮工具调用后紧跟该行，编码错乱（GBK/UTF-8 混写）。

### 修复方向
1. 未启用态**进程生命周期内只提示一次**（module-level flag），或降级为 `debug` 级。
2. 修复该日志的中文编码（源码 UTF-8 写入，确认 stream 编码设置无 GBK 混用）。

### 判据
1. `CHECKPOINT_ENABLED=false` 下连续 5 次工具执行 → 该提示出现 **≤1 次**（反向断言上限）。
2. **反向**：`CHECKPOINT_ENABLED=true` 且快照正常 → 不出现"失败"提示。
3. 日志文本为合法 UTF-8 中文（无乱码字节序列）。

### 变更域与文件
- D2：`server/src/services/tx/checkpoint.service.ts`（提示路径与日志级别）

### 验收命令
```bash
cd server
npx vitest run src/services/tx/checkpoint.service.test.ts
npm run test:acceptance
```

### 回滚
纯日志行为改动，git 还原即回滚。

---

## 任务 4（P2）：convergence-blind-to-failure-loops — 收敛判定对「失败空转」不敏感

### 缺陷
run `4d21813c` 571 秒 / 122 次工具调用 / 0 文件改动 / prompt 累计 320 万 token，全程为
`fs_write` 参数 JSON 失败空转——最终 `finishReason='converged'`，汇报卡显示「收敛判定」，
把「工具持续失败导致的无效循环」误报为「任务正常收敛」，用户无从察觉零产出与 token 浪费。

### 证据
- `agent_runs.state_json`：末 3 轮 `tool_call` 均「0 个调用」+ `done` detail
  「连续 3 轮无新增文件改动 / 证据 / 工具结果变化，我判断已到头」。
- `report_json`：`outcome: converged`、`fileChangeCount: 0`、`toolCallCount: 122`、`promptTokens: 3207236`。
- 同 run 内前置 3+ 轮 `fs_write` 解析失败（见任务 2 证据）。

### 修复方向
收敛判定增加**工具健康度**维度：最近 N 轮中工具失败率（或无效调用占比）超过阈值时，
结束原因为新的 `stalled`，detail 明示「工具参数持续失败（失败率 x%），任务受阻」；
联动 `types/agent-events.ts` 的 `AgentFinishReason`、run-state 汇报卡标签（如「任务受阻」）与前端展示。
`stalled` 为新增枚举时：后端 types、前端 `client/src/types/index.ts` 的 finishReason 联合类型需同步。

### 判据
1. 构造「连续 3 轮工具失败且 0 文件改动」序列 → `finishReason='stalled'`，detail 含失败率。
2. **反向**：「有有效改动后连续 3 轮无改动」→ 仍为 `converged`（既有语义不被误伤）。
3. **反向**：`converged` 的现有用例全部保持绿（语义兼容）。

### 变更域与文件
- D2：`server/src/services/agent/run-state.service.ts`、`server/src/services/agent/agent-loop.service.ts`
- D3 联动（需人批）：`server/src/types/agent-events.ts`
- D2 前端联动（首次需人）：`client/src/types/index.ts`、相关汇报卡组件

### 验收命令
```bash
cd server
npx vitest run src/services/agent/run-state.service.test.ts src/services/agent/agent-loop.service.test.ts
npm run test:acceptance
cd ../client && npm test
```

### 回滚
新增枚举值属向前兼容扩展；若前端联动未就绪可先只落后端 + app 内日志，UI 标签暂不加。

---

## 派单顺序与依赖

1. **任务 1**（P0，独立，无依赖）——先做，直接减少 context_full 中断。
2. **任务 2**（P1，独立）——其回执改进为任务 4 的判据提供更清晰的失败信号。
3. **任务 3**（P2，独立）——纯噪音治理，可与 1/2 并行。
4. **任务 4**（P2，依赖任务 2 的失败语义清晰化）——建议在 2 之后派单。

## 全局约束（喂给 CodeLens 时必须带上）

- 不伪造证据：未执行的验收一律标 UNEXEC。
- 采纳边界：D4（`tests/`、`tasks.json`、账本）必须由人 promote；自动采纳只允许 D1（≤6 文件）。
- 判据草案先进 `server/candidates/<id>.candidate.ts`，promote 前不可原地执行。
- 每条判据至少 1 条反向断言（`judge-audit` 要求反向占比 ≥20%）。
- 改 `src/` 后必须实跑对应验证，未跑 = UNEXEC，不算通过。

## tasks.json 片段（可直接合并到 `server/self-upgrade/tasks.json` 的 `tasks` 数组）

```json
[
  {
    "id": "context-compaction-retry",
    "title": "压缩摘要一次性失败即 context_full 回退，缺可恢复重试窗口",
    "strengthens": "Memory",
    "allowed": [
      "src/services/agent/context-manager.service.ts",
      "src/services/agent/fidelity-checker.ts"
    ],
    "judge": "tests/self-upgrade/context-compaction-retry.test.ts",
    "status": "pending"
  },
  {
    "id": "fs-write-json-escape-recovery",
    "title": "fs_write 参数 JSON 解析失败回执无定位信息，模型原样重试形成失败循环",
    "strengthens": "Act",
    "allowed": [
      "src/tools/builtin/fs-write.tool.ts",
      "src/services/tools/observation-render.ts"
    ],
    "judge": "tests/self-upgrade/fs-write-json-escape-recovery.test.ts",
    "status": "pending"
  },
  {
    "id": "checkpoint-disabled-noise",
    "title": "CHECKPOINT_ENABLED 未开启时每轮工具执行刷屏且中文乱码",
    "strengthens": "Act",
    "allowed": [
      "src/services/tx/checkpoint.service.ts"
    ],
    "judge": "tests/self-upgrade/checkpoint-disabled-noise.test.ts",
    "status": "pending"
  },
  {
    "id": "convergence-blind-to-failure-loops",
    "title": "收敛判定把工具持续失败的空转误报为 converged（0 改动 + 320 万 prompt token）",
    "strengthens": "Judge",
    "allowed": [
      "src/services/agent/run-state.service.ts",
      "src/services/agent/agent-loop.service.ts",
      "src/types/agent-events.ts"
    ],
    "judge": "tests/self-upgrade/convergence-blind-to-failure-loops.test.ts",
    "status": "pending"
  }
]
```

> 注意：合并 `tasks.json` 属 D4 变更（人所有），需人工重锚 `.self-upgrade/baseline.json`；
> `strengthens` 字段请按实际派单归因复核（任务 1 也可归 Memory，任务 4 归 Judge）。