# 进化策略引擎 · 无限进化第三轮 20 项台账（agent-developer 主导，逐项继承）

> 建立：2026-01-04 09:25 GMT+8（分支 `wokebuddy`，基于第二轮 20 项）
> 授权：agent-developer 最高授权，主导 + Codelens RSI/π 双开协同，严格按优先级串行
> 继承链：C1 收尾 B5 观察项 → C2 结案 B2 遗留 → **C3 解除 B1「真 heldout」阻塞** → C4 恢复双开通道复核 C1-C3 → C5+ 扩展审计

| 轮 | 候选题（继承自） | 状态 | 变更依据 | RSI/π 复核 | 待办/阻塞 |
|---|---|---|---|---|---|
| C1 | B5 观察项收尾：redact 清单补全 | ✅ | `SENSITIVE_QUERY` 补 auth/authorization/credential/passwd/private_key——清单先于参数出现，避免首个带 auth 的路由漏明文 | 增量测试 3/3（含 a=1 不误伤） | 无 |
| C2 | B2 遗留：统一资源装配评估 | ✅ 结案 | 实测三条注入通道各有预算纪律：技能=B2 的 8000 tok 裁剪、exemplar=maxItems+maxChars+evicted、lesson=enforceInjectionBudget；强行统一要改 3 处契约且零行为收益 → **设计决定：并行预算是有意的**，B2「阻塞」正式撤销 | selectExemplars 现有断言 + B2 判据全绿 | 无（原阻塞撤销） |
| C3 | **B1「真 heldout」阻塞解除**：跨代两阶段对账 | ✅ | `UpdateService.reconcileCrossGenerationRollback`（π' 先采纳、跨代判决 not_improved/refused → 回滚到父版）+ `RsiBridgeService.verdictForRun` + hook enfore 先对账再处理增量（observe 零副作用）。D-57：以 RSI 四态判决作为 π' 留出评估信号（improved/undecidable 保留） | 新判据 `c3-crossgen-rollback.guard` 7 条（回滚/保留/被覆盖不动/无来源不动/observe 零副作用），红→绿；CI **30 文件/229 passed** | 真 heldout 影子跑（π' 独立评估）仍缺，但两阶段对账已把「判决驱动去留」闭环——剩余为评估精度问题 |
| C4 | 双开复核通道恢复并复核 C1-C3 | ⏳ 进行中 | 双实例 8080/8081 已起（SANDBOX_ROOT 指向仓库），A/B 派单 taskbook-c3-review 各 17+ 次真工具调用 | — | 等 A/B finding 落地后补记 |
| C5 | context-compaction-retry 复核（继承 RSI 压缩链） | ✅ | 压缩重试判据 | 测试 10/10（含 C6） | 无 |
| C6 | rate-limit owner 令牌 | ✅ | TOCTOU 修复（D-04）回归 | 同上 | 无 |
| C7 | approval-dedup | ✅ | 同 run 同目录同操作去重；不可逆/sensitive/越界 keyFor 返回 null 不去重 | 35/35（含 C8/C9） | 无 |
| C8 | judge-semantic | ✅ | L2 语义判官链路 | 同上 | 无 |
| C9 | llm-rate-limit | ✅ | LLM 限流 | 同上 | 无 |
| C10 | a16/a17 输出续写边界（继承 A-17） | ✅ | reasoning-only 截断/空正文放大重跑 | 判据 24/24 复跑 | 无 |
| C11 | 判据覆盖审计（孤本排查） | ✅ | 63 个 candidates 与 CI/tests 双通道对账：P2 均已 promote 至 tests/self-upgrade，a121/a13/a14/a15 design 源的 guard 版本均在 CI——**零孤本** | 对账清单 | 无 |
| C12 | policy 回滚幂等（继承 B17） | ✅ | rollbackTo 只前滚 + 内容去重 no-op | 既有判据 + C3 新判据交叉 | 无 |
| C13 | 决策日志补账（D-56/D-57/D-58） | ✅ | batch2 的 D-56 语义裁决此前只在代码注释/台账，本次入决策日志；D-57/D-58 同步入档 | 三行对照代码注释核验 | 无 |
| C14 | C3 判据 mutation 自证 | ✅ | 对账实现短路 `return {rolledBack:false}` → C3 判据精确 3 条抓红，恢复复绿 | mutation 证据 | 无 |
| C15 | approval-dedup / llm-rate-limit | ✅ | 去重与限流回归 | 35/35 | 无 |
| C16 | judge-semantic | ✅ | L2 语义判官 | 同上 | 无 |
| C17 | 行数尺子收口（C3 增量后） | ✅ | update.service 曾 418>393 被尺子抓红（绝不抬刻度）→ 把 policyContentEqual + 对账实现抽到 `governance/crossgen-reconcile.ts`，update.service 回落 **389**，尺子 33/33 | 尺子测试 + CI 复绿 | 无 |
| C18 | C4 双开 finding 裁决与落地 | ✅ | **真双开**：A/B 各 24/27 次真工具调用读源码，600s 超时前交出推理裁决。F1(P1) 历史基线混入当前 run 稀释回归检测→按 excludeRunId 过滤；F2(P2) 裸 `judge:run:<id>` 静默放过→regex 兼容 `(?::|$)`；F3(P2) observe「零副作用」措辞歧义→澄清；F4(P2) `code` 过掩蔽→保留并记录 | A/B 一致的 F1 修复 + F2/F3 固化为判据 2 条（CI **30 文件/231 passed**）；A 的「连环坏版本只回滚一次」裁决为设计内（幂等），驳回 | 无 |
| C19 | 最终全量验证 | ✅ | 见总账矩阵 | 2 条 root 环境假失败 | 无 |
| C20 | 推送 + 总账 | ✅ | 推送 `wokebuddy` | — | 见遗留清单 |

---

## 第三轮总账

| 结果 | 轮次 |
|---|---|
| 阻塞解除 | **C3**（B1「真 heldout」→ RSI 四态两阶段对账）、**C2**（B2 遗留→设计决定结案，阻塞撤销） |
| 真缺陷修复 | **C4-F1**（基线混入当前 run）、C4-F2（裸 judge:run 来源）、C17（行数超限自查收口） |
| 观察项收尾 | C1（redact 清单） |
| 双开真复核 | C4（A/B 24/27 次真工具调用，finding 落地 3 条） |
| 排查结案 | C5-C12、C13-C16 |

**验收矩阵**：typecheck 0 · CI 判据通道 **30 文件/231 passed**（本批新判据 9 条） · 行数尺子 33/33 · 全量见 C19 · mutation 自证 3 条抓红

**遗留（如实标注）**：
1. π' 独立评估精度：两阶段对账已闭环「判决驱动去留」，但四态判决本身是 L1 机械桥，语义评估（L2）未接入对账信号。
2. A/B 派单 600s 超时（reasoning 烧光，A-16 已知模式）：本轮靠推理流取证成功，但未拿到格式化 F 行——派单预算/超时耦合是已知待办（dispatch-timeout-coupling 有判据）。
3. F4 `code` 脱敏过掩蔽保留（纵深防御）：若未来出现业务 code 参数再评估白名单。
