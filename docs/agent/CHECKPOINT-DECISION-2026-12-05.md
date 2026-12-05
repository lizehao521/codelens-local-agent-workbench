# 工作区快照（Checkpoint）默认关闭 → 产品决策请求

> 编号：C6（RSI/π 遗留清仓）　日期：2026-12-05　类型：产品决策请求（只读分析，未改任何代码/配置）
> 结论先行：默认值保持不变（默认关闭）；是否改为默认开启须由产品负责人裁决。

## 1. 现状证据

### 1.1 默认关闭（文件:行号）
- `server/src/config/env.ts:112` — `CHECKPOINT_ENABLED: z.string().default(''),`（出厂默认为空串）。
- `server/src/config/env.ts:316-318` — `parseBool` 只认 `1/true/yes/on`，空串 → `false`。
- `server/src/config/env.ts:410` — `checkpointEnabled: parseBool(env.CHECKPOINT_ENABLED)`，默认解析为 `false`。
- 根 `.env.example` 未列出该变量（不提供任何开启示例）；`deploy/codelens.env.example:10` 才写 `CHECKPOINT_ENABLED=true`（部署模板，非引擎默认）。
- 关闭时的硬闸：`agent-loop.service.ts:717/745` 仅在 `this.deps.checkpoint?.enabled` 为真才 `capture`；`checkpoint.service.ts:299` 未启用抛 `CheckpointDisabledError`；`checkpoints.controller.ts:97/135/146` 返回 409 `CAPABILITY_DISABLED`。

### 1.2 sys.exec / MCP 路径不产生快照
- 快照白名单只认 `fs.write`：`agent-loop.helpers.ts:50`（`selectFilesToSnapshot`）与 `:69`（`selectCreatedFiles`）均为 `if (item.toolCall.tool_name !== 'fs.write') continue;`。
- `sys.exec` 走 `server/src/tools/builtin/sys-exec.tool.ts`，该文件全文检索 **0 处** checkpoint/snapshot/capture 引用 → 命令对工作区文件的任意写入都不会被快照。
- MCP 工具经 `server/src/services/mcp/` 的 MCP manager 执行，调用名非 `fs.write`，不进白名单 → 同样无快照。
- `README.md:78` 已把「**sys.exec/MCP 无快照**」明列为未变边界。

## 2. 收益 / 风险

### 默认关闭（现状）
收益：
1. 零额外磁盘与写 IO，回滚面最小，无 blob 目录膨胀。
2. 不制造「拍到却回滚不到」的假安全：sys.exec/MCP 改动本就不在快照内，关闭避免误导。
3. 快照服务异常面不暴露，主流程无牵连。
风险：
1. `fs.write` 覆盖/删除无「改了能退回」的安全网，误改难恢复。
2. 无「每轮改了什么」的前后差异证据链，事故难复盘。
3. 高危写只能靠审批事后无回溯手段。

### 开启
收益：
1. `fs.write` overwrite 前自动捕获、可按 id 回滚，误改有退路。
2. 生成 before/after + diff 证据链，便于审计与事故复盘。
3. 提供 undo 入口，提升高危写场景信心。
风险：
1. 真实磁盘与写放大（见 §3），长期累积需清理策略。
2. **覆盖幻觉**：易被误解为「全部改动都可回滚」，但 sys.exec/MCP 实际不拍（`README.md:78`）。
3. 快照服务自身故障/维护带来噪声负担（虽有 try/catch 不阻断主流程）。

## 3. 体积与写放大估算
假设：单文件 1 MiB、每文件每天覆盖 100 次、保留 20 版。
- 单文件日写放大 = 100 次 × 1 MiB = 100 MiB/天
- 单文件月写放大 ≈ 100 MiB × 30 = 3,000 MiB ≈ 2.93 GiB/月
- 单文件稳态留存（保留 20 版）= 1 MiB × 20 = 20 MiB
- 示例 50 个受管文件：月写放大 ≈ 2.93 × 50 ≈ 146.5 GiB/月；稳态留存 ≈ 20 MiB × 50 ≈ 0.98 GiB
- 量级：**GB/月级别**，随「文件数 × 覆盖频率 × 保留版数」线性放大；保留版数是留存主杠杆。
（保留闸：`CHECKPOINT_MAX_BYTES` 默认 50MB/快照、`CHECKPOINT_MAX_RUNS` 默认 20，可压制单次与总量。）

## 4. 补快照改动面（只列，不实现）
让 sys.exec / MCP 路径也有快照，需触碰（均为待评估项）：
- `server/src/services/agent/agent-loop.helpers.ts`：`selectFilesToSnapshot` / `selectCreatedFiles` 扩展非 `fs.write` 识别，或新增「执行后 diff 探测」。
- `server/src/services/agent/agent-loop.service.ts`：`capture` / `captureAfter` 调用点（:717/:745）适配「无显式清单、按执行后增量」的捕获。
- `server/src/tools/builtin/sys-exec.tool.ts`：执行前后工作区目录指纹/增删改探测（当前无任何 checkpoint 逻辑）。
- `server/src/services/mcp/`（MCP manager）：工具调用前后的工作区差异钩子。
- `server/src/services/tx/checkpoint.service.ts`：capture 支持「无预设白名单、按目录 diff」模式。
（以上仅列改动面，未实现；默认开启前须先消除「覆盖幻觉」。）

## 5. 两方案验证与回滚
### 方案 A：维持默认关闭
- 验证命令：`node scripts/check-file-size.mjs`、`node scripts/check-task-metadata.mjs`；复核默认：`server/src/config/env.ts:112` 仍为 `default('')`、`parseBool('') === false`。
- 回滚：无需回滚（不改默认值即零变更）。
### 方案 B：改为默认开启（需产品批准后另立任务）
- 验证命令：`cd server && npm run test:acceptance`（含 `tests/checkpoint-*.test.ts`）；`node scripts/check-file-size.mjs`；钉住默认值的用例会变红，需同步更新（属预期）。
- 回滚：把 `env.ts:112` 默认改回 `default('')` 并撤销开启示例；无数据迁移。

## 6. 结论边界
- 本次**默认值保持不变**：`CHECKPOINT_ENABLED` 仍默认关闭，未翻转任何代码或配置默认。
- 是否改为默认开启**须产品负责人批准**，且先补齐 §4 改动面、消除 sys.exec/MCP 覆盖幻觉。
- 本文档仅为决策请求，不含实现。
