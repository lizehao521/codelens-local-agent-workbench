# 进化策略引擎 · 无限进化 20 轮台账（实时更新）

> 建立：2026-01-04 01:30 GMT+8（分支 `wokebuddy`）
> 授权：用户赋予进化策略引擎**最高授权**，主导 + Codelens RSI/π 协同，严格按优先级串行推进，不跳项、不并行
> 每轮格式：处理状态 → RSI/π 复核结论 → 变更依据 → 待办/阻塞
> 红线：不推 main、不开 PR、不删数据、不动密钥；tests/ 判据基线不动；判据入 CI 仅限既有通道

---

## 授权章程（进化策略引擎 · 最高授权）

| 类别 | 内容 | 处置 |
|---|---|---|
| 自动推进 | 仓库内读写、测试/探针运行、判据 promote、本地提交、合并本地分支、文档记录 | 直接执行 |
| 自动审核通过即推进 | 判据红→绿复验、mutation 验证、零回归验收、非 root 环境假失败复验 | 直接执行 |
| 需人工批准 | 合并/推送 `main`、开 PR、改远端保护分支、轮换密钥 | **不做**，标注阻塞点 |
| 已获授权 | 向 `wokebuddy` 分支推送（用户已明示） | 可推 |

## 20 轮候选题（按优先级串行，六维适应度评分）

评分维度（引擎 SKILL 权重）：可行性 25 / 效果 25 / 风险 20 / 成本 15 / 创新 10 / 可回滚 5。

| 轮 | 候选题 | 优先级 | 适应度 |
|---|---|---|---|
| R1 | 合并本地 main（用户指定，已核实为祖先提交） | P0 | 4.9 |
| R2 | a52 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R3 | a53 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R4 | a121-a13-wiring 判据 promote 入 CI 判据通道 | P0 | 4.7 |
| R5 | wiring 判据「baseVersion 漂移→拒绝」测试名与断言不符（假测试） | P1 | 4.2 |
| R6 | a121 单调门生产注入（runtime 组合根，当前 hook 永不注入=孤岛） | P1 | 3.8 |
| R7 | a13 resource-memory 真实使用点或显式结案 | P1 | 3.2 |
| R8 | shouldDegrade 语料级误判排查（结果层措辞误降级） | P1 | 4.0 |
| R9 | readErrorBody 截断上限与降级正则交互 | P2 | 3.6 |
| R10 | convergence 多工具轮签名覆盖（argsDigest 只覆盖单工具？） | P2 | 3.6 |
| R11 | agent-loop.helpers 路径/符号链接安全（trae-bot D31 相邻面） | P2 | 3.4 |
| R12 | task-decomposer DAG 边去重/环检测边界 | P2 | 3.3 |
| R13 | monotonic-gate 空键/版本漂移边界 | P2 | 3.2 |
| R14 | MCP 首次人审（D28）会话缓存正确性 | P2 | 3.2 |
| R15 | probe 取消路径落库语义 | P2 | 3.0 |
| R16 | argsDigest 老数据序列化兼容 | P2 | 3.0 |
| R17 | orchestration running Set 死字段清理 | P3 | 2.6 |
| R18 | fs-read 截断与 argsDigest 交互写真 | P3 | 2.8 |
| R19 | trial-lock SSRF 修复回归复核（trae-bot） | P3 | 2.8 |
| R20 | 全量验证 + 推送 + 汇报 | P0 | 4.9 |

---

## 轮次记录（实时）

### R1 · 合并本地 main（用户指定）

| 字段 | 内容 |
|---|---|
| 处理状态 | ✅ 完成 |
| 变更依据 | 用户指令「只合并本地的main」。实测本地 `main`=`e261d97`，`git merge-base --is-ancestor` 判定**已是 `wokebuddy` 祖先**，`git merge main` 报 Already up to date，零改动零冲突。不拉取远端 main（用户限定"本地"） |
| RSI/π 复核 | 督导写真：祖先关系双向核对（is-ancestor + merge-base=e261d97）；确认未引入远端 `eebf4a8/3f3568e` 两提交 |
| 待办/阻塞 | 无。远端 main 领先 2 提交未合（用户明示只合本地 main） |
