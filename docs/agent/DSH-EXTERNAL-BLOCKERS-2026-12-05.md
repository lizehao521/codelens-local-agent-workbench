# DSH 外部阻塞清单（2026-12-05）

> 范围：C5 `dsh-tools-not-installed`。只登记外部阻塞与清查证据；**本轮不安装、不改配置、不写假调用示例、不臆造工具名**。
> 证据源：`skills/dsh/README.md`、`skills/dsh/manifest.json`、`docs/agent/CODELENS-MANUAL.md` §6/§10、`server/src/tools/builtin/index.ts`、`server/self-upgrade/backlog.json`、`scripts/install-dsh-preset.mjs`。未读 `.artifacts` 旧账。

## 0. 口径声明（能力视图）

- 19 个 DSH 工具一律标 `unavailable-external`：能力视图只登记「存在、依赖外部宿主、当前不可调用」，**不得写成可调用工具**。
- 内置注册表 `server/src/tools/builtin/index.ts` 的 `BUILTIN_TOOLS` 共 **28** 个，全部为 CodeLens 自研工具，**不含任何 DSH 工具**（已核对导入行 4-31）。
- 本轮仅落盘本清单：不安装插件、不改工具注册/配置、不改技能库、不写任何调用示例；下文 DSH 行均为阻塞登记，非可执行能力。

## 1. 19 个 DSH 工具逐条表

**共享列注（表内 A / E / R 简写）**
- **A｜宿主需求**：DSH 宿主 tool service（`defineTool` 运行时解析 + 插件装载）+ 插件注册配置项 + 宿主侧凭据/环境。
- **E｜当前不可用证据**：README「未安装」段（19 个 `.mjs` 需 DSH 宿主 tool service，不能独立 CLI）；`skills/dsh/tools/` 目录在本仓库缺失（仅 `manifest.json`/`README.md`/`skills/`）；MANUAL §10「DSH 19 个工具未安装」；`backlog.json` 条目 `dsh-tools-not-installed` = `open`。
- **R｜解除条件**：先按 §3 清查补全工具名与宿主版本/配置/凭据 → 装回 DSH 宿主 + 19 个 `.mjs` + 注册配置与凭据 → 以宿主冒烟（最小可用）验证后才可改标为可用。

| # | 工具名 | 宿主需求 | 当前不可用证据 | 解除条件 |
|---|--------|---------|--------------|---------|
| 1 | UNEXEC（工程工具 1/16，名称未随仓库留存） | A | E | R |
| 2 | UNEXEC（工程工具 2/16） | A | E | R |
| 3 | UNEXEC（工程工具 3/16） | A | E | R |
| 4 | UNEXEC（工程工具 4/16） | A | E | R |
| 5 | UNEXEC（工程工具 5/16） | A | E | R |
| 6 | UNEXEC（工程工具 6/16） | A | E | R |
| 7 | UNEXEC（工程工具 7/16） | A | E | R |
| 8 | UNEXEC（工程工具 8/16） | A | E | R |
| 9 | UNEXEC（工程工具 9/16） | A | E | R |
| 10 | UNEXEC（工程工具 10/16） | A | E | R |
| 11 | UNEXEC（工程工具 11/16） | A | E | R |
| 12 | UNEXEC（工程工具 12/16） | A | E | R |
| 13 | UNEXEC（工程工具 13/16） | A | E | R |
| 14 | UNEXEC（工程工具 14/16） | A | E | R |
| 15 | UNEXEC（工程工具 15/16） | A | E | R |
| 16 | UNEXEC（工程工具 16/16） | A | E | R |
| 17 | UNEXEC（辅助工具 1/3） | A | E | R |
| 18 | UNEXEC（辅助工具 2/3） | A | E | R |
| 19 | UNEXEC（辅助工具 3/3） | A | E | R |

> 计数：逐条 **19**（16 工程 + 3 辅助；依据 `install-dsh-preset.mjs` 头注「16 工程工具 + 3 辅助 + 48 技能」与 README「19 个 .mjs」）。**19 条工具名全部 UNEXEC**——仓库内无权威逐名清单，见 §3。

## 2. 未入库技能单列

**`hermes-translation-loss-reduction`**（文件在 `skills/dsh/skills/hermes-translation-loss-reduction/SKILL.md`；技能库未收录，47/48）。

- 拒因（实证）：名称 33 字符、无分隔符（32 个 `[A-Za-z0-9_-]` 连续字面量），命中 `server/src/services/skills/skill-library.service.ts` 的 `SECRET_PATTERNS.opaque_token = /\b[A-Za-z0-9_-]{32,}\b/`（「长不透明 token」），`assertNoSecret` 抛 `SKILL_SECRET_DETECTED` 且不回显原文。README 与 MANUAL §6/§10 一致记载「名称过长触发密钥规则」。
- 可选裁定：
  1. **改名**（改为 ≤31 字符别名，如 `hermes-translation-loss`）：零代码，按正常 API 重新入库；影响 = 技能库名与文件目录名/引用需同步，依赖全名的检索词会失配。
  2. **加白名单**（在 `assertNoSecret`/`SECRET_PATTERNS` 对已知技能名放行）：保名可入库；影响 = **改的是判据/安全扫描逻辑（人所有）**，须 `attribution=human` 并重锚 `.self-upgrade/baseline.json`，且放宽密钥规则须评估误放行风险。
- 本轮不做任一裁定，仅登记待产品/判据维护人裁决。

## 3. 清查方法（补全 19 个工具名，UNEXEC 解除路径）

仓库内**无**权威逐名清单：`skills/dsh/tools/` 缺目录；`manifest.json` 无 tools 字段；`install-dsh-preset.mjs` 从外部 `--src/.../tools/*.mjs` 动态 `readdirSync` 复制（名称不入库）；全仓 `defineTool` 仅 README 1 处、`server/src` 0 处。故：
1. 取原始 preset 包 `DSH-16工具-48技能_*.zip` 的 `tools/`，`ls tools/*.mjs` 得 19 个文件名；
2. 逐个读 `.mjs` 的 `defineTool({ name, ... })` 与所需宿主版本/配置/凭据；
3. 回填 §1「工具名 / 宿主需求」列，把 UNEXEC 置换为实测值；
4. 若包不可得，保持 UNEXEC 并在能力视图维持 `unavailable-external`，不得臆造名称或数量。

## 4. 确认计数

- 19 条工具：**确认 0 / UNEXEC 19**（数量 19 由 README/MANUAL/backlog/installer 佐证；逐名未确认）。
- 1 条技能：**确认 1 / UNEXEC 0**（名称、33 字符、命中 `opaque_token` 均文件级实证）。
