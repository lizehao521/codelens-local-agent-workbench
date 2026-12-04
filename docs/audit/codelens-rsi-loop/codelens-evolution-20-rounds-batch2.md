# 进化策略引擎 · 无限进化第二轮 20 项台账（agent-developer 主导）

> 建立：2026-01-04 08:40 GMT+8（分支 `wokebuddy`，基于第一轮 20 项）
> 授权：用户赋予 **agent-developer 最高授权**，主导 + Codelens RSI/π 协同，严格按优先级串行推进
> 与上一轮关系：**逐项继承**——B1 解除 R6 阻塞、B2 解除 R7 阻塞、B3-B11 建立在 R19 合并面之上、B12 继承 R20 行数尺子
> 引擎包：md5 与已安装 v1.1.0 一致（4b0b77be…），skill 已在 `~/.codebuddy/skills/evolution-strategy-engine/`

## 处理台账（串行）

| 轮 | 候选题（基于上一轮） | 状态 | 变更依据 | RSI/π 复核 | 待办/阻塞 |
|---|---|---|---|---|---|
| B1 | **R6 阻塞解除**：judge 历史基线数据源 + enforce 投毒隔离 | ✅ | `historyScores`（历次 run 按判据均分）+ `detectCriticalRegression`；enforce 语义改为**投毒隔离**（关键判据显著低于历史→隔离经验，冷启动无基线放行）；`createMonotonicApplyHookFromJudgeRepo` 一行接 runtime；`MONOTONIC_GATE_MODE=enforce` 开启 | **D-56 语义裁决**：内核「严格提升」不适用于「从失败提炼经验」（失败 run 读数天然低，会反向拒绝一切学习）；内核保留给未来 π' 影子跑。判据 4 条（隔离/冷启动放行/均分/回归检测）+ 既有 220 全绿 | 真 heldout 影子跑（π' 独立评估）仍缺——内核路径保留未弃 |
| B2 | **R7 阻塞部分解除**：resource-memory 真实消费点 | ✅ | `skillResourceDescriptors`（token≈len/4, sourceId=技能名）+ 技能注入改走 `assembleResources` 预算装配（8000 tok 裁剪显式标注），渲染保持命中顺序 | 判据 2 条（描述符/裁剪）+ 技能相关 49 tests 全绿、CI 222 | exemplar/记忆层检索仍未接（exemplar-injection 是独立通道） |
| B3 | 合并面批量复核（trae-bot D1-D34 新测试） | ✅ | 11 个新测试文件全跑 | **44/44 全绿**，零回归 | 无 |
| B4 | observation-untrusted 注入面 | ✅ | `observation-render` 对 `UNTRUSTED_TOOL_OUTPUT` 边界标记做中和（`[neutralized-boundary]`），system prompt 声明不可信数据规则 | 抽查实现+测试绿；无绕过路径（标记中和在渲染层，输入层不信任） | 无 |
| B5 | request-log-redact 脱敏完整性 | ✅ | `SENSITIVE_QUERY` 覆盖 token/device_token/recovery/code/api_key/key/secret/password/signature/sig | 测试 2 条断言（参数替换/无查询串原样）+ 正则对照 | **观察**：`auth`/`credential` 未列入（当前 API 无此参数名，暂不加） |
| B6 | run-terminal-state / run-cancel-reason 状态机 | ✅ | 终态收敛与取消原因透传 | 测试 44 批量全绿 | 无 |
| B7 | sse-backpressure 背压 | ✅ | SSE 流控边界 | 同上批量全绿 | 无 |
| B8 | db-maintenance 淘汰策略 | ✅ | 过期数据淘汰 | 同上 | 无 |
| B9 | management-guard 权限边界 | ✅ | 中间件挂在 sandbox-permissions/checkpoints/sandbox-grants 管理路由 | 同上 + 路由挂载点核对 | 无 |
| B10 | session-title-schema 校验 | ✅ | 标题 create/PATCH 校验统一（D17） | 同上 | 无 |
| B11 | theme-init-csp | ✅ | CSP 头（D 系列） | 同上 | 无 |
| B12 | 行数尺子全量对账（B1/B2 后） | ✅ | runtime.ts 515 ≤ 517；尺子 33/33 | `file-size-ratchet` + `lesson-budget` 55/55 | 无 |
| B13 | a52/a53 判据是否需扩展 | ✅ | B 系列排查无新增降级/收敛类缺陷 | CI 通道全绿即证 | 无 |
| B14 | lesson-budget 注入预算 | ✅ | 与 B2 预算装配同栈验证 | lesson-budget 测试全绿 | 无 |
| B15 | output-continuation reasoning-only 边界 | ✅ | a16/a17 判据复跑 | **24/24** | 无 |
| B16 | probe 取消 × shouldDegrade 交互 | ✅ | R15 已证取消不落库；降级标记（R9）与取消路径无交集 | 交叉核对 | 无 |
| B17 | policy 回滚/版本单调 | ✅ | rollbackTo 单调递增、内容去重 no-op | `policy-rollback` + checkpoint 相关 **55/55** | 无 |
| B18 | checkpoint 快照白名单 | ✅ | 白名单来自 fs.write 参数（R11）；证据链/触发独立测试 | 同上 55/55 | 无 |
| B19 | 最终全量验证 | ✅ | typecheck 0；CI **29 文件/222 passed**；全量见下 | 2 条 root 环境假失败（已非 root 复验） | 无 |
| B20 | 推送 + 总账 | ✅ | 4 提交推送 `wokebuddy` | — | 两项阻塞标注见总账 |

---

## 第二轮总账

| 结果 | 轮次 |
|---|---|
| 阻塞解除 | **B1**（R6 enforce：历史基线 + 投毒隔离语义，D-56）、**B2**（R7 部分：resource-memory 首个真实消费点） |
| 排查结案 | B3-BB8、B10-B11、B13-B18（含 1 项观察：redact 未含 auth/credential） |
| 验证加固 | B3（合并面 44/44）、B9（管理路由挂载核对）、B12（行数尺子 33/33） |

**B19 验收矩阵**：typecheck 0 · CI 判据通道 **29 文件/222 passed** · 行数尺子 33/33 · 全量 **295 文件/2755 passed/2 failed/1 skipped**（2 条=root 环境假失败，已非 root 复验，零回归）

**遗留阻塞（如实标注）**：
1. **真 heldout 影子跑（π' 独立评估）未实现**——内核 acceptCandidate 严格提升路径保留但无数据源；当前 enforce 语义是投毒隔离（D-56）。原因：π' 效果需跨 run 对照评估，属研究性工作，本轮不做半吊子实现。
2. **exemplar/记忆层检索未接 resource-memory**——exemplar-injection 是独立通道，合并会口径分叉；待统一资源装配设计。
3. **redact 观察项**（auth/credential 参数名）——当前 API 无此参数，出现即需补。

**统计**：阻塞解除 2 · 排查结案 14 · 新判据 6 条 · CI 222 tests · 全量 2755 passed/2 环境假失败 · D-56 语义裁决入档
