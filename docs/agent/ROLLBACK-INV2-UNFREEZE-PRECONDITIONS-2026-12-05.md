# Rollback / INV-2 冻结 → 解封前置条件登记（2026-12-05）

> 范围：本文只登记「解封前置条件」，**不解除冻结、不改任何代码/默认值**。
> 冻结状态维持不变：`CHECKPOINT_ENABLED` 仍默认关闭，rollback/INV-2 仍不支持自动/多代回退。
> 权威规格：`docs/agent/spec.md`；操作面：`docs/agent/CODELENS-MANUAL.md` §5 / §10。

## 1. 冻结现状（代码/文档证据）

- **能力开关默认关闭**：`server/src/config/env.ts:112` `CHECKPOINT_ENABLED: z.string().default('')`，
  经 `env.ts:410` `checkpointEnabled: parseBool(env.CHECKPOINT_ENABLED)` 解析；空串 → false。
  README「关键边界」亦写明「CHECKPOINT_ENABLED 默认关闭」(`README.md:78`)。
- **回滚是唯一写操作的强闸门**：`server/src/controllers/checkpoints.controller.ts`
  闸门1 能力未开 → 409（`:96-98`、`:134-136`、`:145-147`）；闸门2 缺显式头
  `x-codelens-confirm: rollback` → 400（`:102-112`、`:149-158`）；服务层再挡一道
  `checkpoint.service.ts:572` `if (!this.enabledFlag) throw new CheckpointDisabledError()`。
- **当前只支持**（单快照 / 单代还原内容）：
  - 按快照 id 或 run 粒度回滚，逐文件写回内容并删「本 run 新建且内容未变」的文件
    （`checkpoint.service.ts:552-571`、`:592-618`）。
  - 保留策略：默认最多 20 个 run 或 200 MB，先到先淘汰，pinned 永不淘汰
    （`checkpoint.service.ts:977-983`）。
- **当前不支持**（刻意语义）：
  - 不还原 `rename` 结构变更：`fs.write rename a→b` 回滚只还原 `a`，不删除产物 `b`
    （`checkpoint.service.ts:561-568`）。
  - 回滚**只写回快照内文件**，不删除快照之外的新文件、不把工作区恢复成绝对状态
    （`checkpoints.controller.ts:22-27`）。
  - **无自动回退、无多代回退**：INV-2 仅作一致性旁路检测
    （`cross-generation-consistency.ts:79-87`：not_improved ∧ rollback ∧ 无停滞 → contradiction），
    不触发任何自动回退动作。
- **文档口径**：手册 §10 明确「缺 rollback / 多代回退 / 留出集验证的端到端判据」
  (`CODELENS-MANUAL.md:238`)。

## 2. 解封前置条件（三条硬门槛，缺一不解封）

### 2.1 真实数据样本要求
- 数量：≥ 30 次真实 run 的回滚演练，覆盖 ≥ 5 个工作区，每次至少含 1 个 `create` 与 1 个 `modify`。
- 场景：overwrite 还原、create 撤销、rename 后回滚、pruned 快照拒回滚、跨会话越权拒绝，各 ≥ 3 例。
- 脱敏口径：只保留 relPath/sha256/size/操作类型/report 结构；**不得含文件正文、密钥、用户路径**。

### 2.2 人工批准流程
- 签署人：仓库 Owner（human）+ 至少 1 名 code owner 复核，双签生效；Agent 不得代签。
- 需要证据：2.1 的样本报告、回滚 e2e 判据跑通日志、INV-2 一致性报告、零改动 diff。
- 批准记录落盘：`agent-decisions/`（ADR 编号）与 `.self-upgrade/ledger.jsonl` 各登记一条可验证记录。

### 2.3 单代回退上限
- 允许退 **1 代**（单快照 / 单 run 还原），不得链式跨代回退。
- 每代保留期：沿用现有策略（≤ 20 run 或 ≤ 200 MB，先到先淘汰，pinned 除外）；
  解封后仍不得突破此上限，超出即 pruned，正文不可回读。

### 2.4 审计留痕字段（每次回滚必须落全）
- `operator`（操作者）、`timestamp`（UTC）、`checkpointId`、`runId`、
  `beforeSha256` / `afterSha256`（逐文件前后 hash）、`reason`（回退理由）、`approveRef`（批准 ADR 编号）。

## 3. 明确禁止

- **禁止自动回退**：任何自动触发的 rollback 均视为越权。
- **禁止多代回退**：不得实现跨代链式回退。
- **禁止 Agent 自批**：Agent 不得作为批准人、不得代签批准记录。
- **本轮不改冻结与代码**：`CHECKPOINT_ENABLED` 默认值、rollback/checkpoint 代码零改动。

## 4. 解封单模板（UNFREEZE-REQUEST）

| 字段 | 内容 |
|---|---|
| 标题 | Rollback/INV-2 解封申请 — <范围> |
| 风险 | <误覆盖 / 二次破坏 / 越权回退风险描述> |
| 回滚 | <解封后如何退回冻结态> |
| 批准人 | <human Owner> + <code owner>（双签） |
| 有效期 | <YYYY-MM-DD 起 至 YYYY-MM-DD 止> |

> 本模板仅为登记格式，**不代表解封生效**；实际解封须走 2.2 人工批准并另开 ADR。
