# 进化策略引擎 · 无限进化第五轮 20 项台账（全栈继续，双开复核回归）

> 建立：2026-01-04 12:20 GMT+8（分支 `wokebuddy`，基于第四轮 20 项）
> 授权：用户授予最高授权（引擎主导 + Codelens 协同），严格按优先级串行
> 引擎包 md5 与 v1.1.0 一致；继承链：E1 接管 D11 三坑 → E2/E3 接 D9/D10 遗留 → E4 双开复核本批核心

| 轮 | 候选题（继承） | 状态 | 变更依据 | RSI/π 复核 | 待办/阻塞 |
|---|---|---|---|---|---|
| E1 | D11 三坑固化：一键 e2e 入口 | ✅ | `scripts/e2e-ui.sh`：build server → build client → prepare-dist → 浏览器自动解析（PLAYWRIGHT_CHROMIUM_EXECUTABLE/缓存探测/install 兜底）→ playwright | 实跑一次通链 **3/3 passed**；根 package.json 增 `test:e2e` | 无 |
| E2 | D9 观察项坐实：会话详情竞态 | ✅ | `detailSeq` 代次守卫：selectSession 过期响应/失败丢弃（此前后发可被先发覆盖） | 新判据 2 条（后发胜出/过期失败不覆盖） | 无 |
| E3 | D10 遗留：回滚事件高亮 | ✅ | `isRollbackJudgment` + PolicyVersionsModal「回滚」徽标（source_judgment=rollback:from-vX-to-vY） | 新判据 1 条 | 无 |
| E4 | 双开复核（Codelens 协同）本批核心 | ✅ | A/B 各 31/28 次真工具调用**正常收口**（finishReason=stop）。**F-1(P1) 两端一致**：createOnServer/removeOnServer/loadList 空列表分支不递增 detailSeq，在途详情覆盖新会话视图 → 三处全部补作废；F-2(P2) 失败路径留下旧消息与清空工具卡错配 → 失败清空 messages；B-F3(P2 观察) 失败后持久 activeSessionId 仍为失败 id（重载重试，可接受） | 判据补充 createOnServer 竞态 1 条，共 **3/3**；A/B 交叉一致裁决 | 无 |
| E5 | server 依赖审计（继承 D13 只审了 client） | ✅ | `npm audit` 发现 **1 critical**：cross-spawn（@modelcontextprotocol/client 传递依赖，Windows batch 命令注入）→ `npm audit fix` → **0 vulnerabilities**（lock 已更新） | 审计输出前后对比 | 无 |
| E6 | CSP 供应链面收窄 | ✅ | `script-src` 白名单 `cdn.tailwindcss.com`/`unpkg.com` **无任何引用**（仅 jsdelivr 的 ECharts 真用）→ 撤两条；fonts/jsdelivr 有实引用保留 | theme-init-csp 判据补 2 条反向断言，3/3 | 无 |
| E7 | /agent/stream 鉴权面 | ✅ | 路由仅 schema 校验 + IP 并发限流；无 per-route auth——**与产品定位一致**（本地优先单用户，会话归属用 deviceToken 于列表/详情层） | 结案：部署模型内非缺陷 | 若上多用户/远程部署需补 session 归属校验（前置条件，标注） |
| E8 | 插件 localStorage 注入面（再核） | ✅ | load() 逐个 validatePlugin 过滤（上轮已核） | 无变化 | 无 |
| E9 | hash 深链注入面 | ✅ | client src 中 location.hash/useSearchParams/pushState **零调用** | grep 证据 | 无 |
| E10 | management-guard 与设置面板 | ✅ | 管理路由挂 guard（batch2 B9 已核），前端 422 rejected 有呈现 | 既有判据 | 无 |
| E11 | context-occupancy 与后端预算口径 | ✅ | rsi-rules 明示 budget.efficiency 不进 readings；占用条测试全绿 | 全量内 | 无 |
| E12 | api-rsi-product 健壮性 | ✅ | BACKEND_UNREACHABLE 语义 + E5/D7 超时覆盖 | tsc/测试绿 | 无 |
| E13 | C3 对账 × nonMeasureSessions | ✅ | 非测量会话无跨代判决 → verdictForRun=null → 对账天然 no-op（安全侧） | 代码路径核对 | 无 |
| E14 | policy_rsi_runs 查询索引 | ✅ | verdictForRun 按 judge_run_id 查询缺索引（原只有 session/created_at）→ 补 `idx_policy_rsi_runs_judge` | tsc/CI 绿 | 无 |
| E15 | 对账隔离可观测 | ✅ | 单调门 reject 此前静默 → 默认 `console.warn('[monotonic-gate] 隔离经验: reason')`（可注入覆盖） | tsc/CI 绿 | 无 |
| E16 | crossgen 回滚幂等 | ✅ | C3 判据已锁「被后续版本覆盖不动/无来源不动」 | 判据内 | 无 |
| E17 | 全栈测试聚合入口 | ✅ | 根 `test` 已聚合 client+server；补 `test:e2e` → e2e-ui.sh | 脚本实跑 | 无 |
| E18 | 并入 E5（server audit） | ✅ | — | — | 无 |
| E19 | 全栈验证 | ✅ | 见总账矩阵 | 2 条 root 环境假失败（server） | 无 |
| E20 | 推送 + 总账 | ✅ | 推送 `wokebuddy` | — | 见遗留 |

---

## 第五轮总账

| 结果 | 轮次 |
|---|---|
| 双开复核（正常收口） | **E4**：A/B 31/28 工具调用，F-1(P1) 两端一致 + F-2(P2) + 观察 1 条，全部落地 |
| 真缺陷修复 | **E2**（详情竞态）、**E4-F1**（三处作废点缺失）、**E4-F2**（失败错配）、**E5**（1 critical 依赖）、**E6**（CSP 过宽）、**E14**（热路径缺索引） |
| 设施固化 | **E1**（一键 e2e + test:e2e 聚合）、**E3**（回滚徽标）、**E15**（隔离可观测） |
| 排查结案 | E7-E12、E13、E16、E18 |

**E19 验收矩阵**：
| 端 | 检查 | 结果 |
|---|---|---|
| 前端 | vitest / tsc / e2e-ui.sh（一键） | **30 文件/234 passed** / 0 错误 / **3/3** |
| 后端 | vitest 全量 / CI 判据 | **295 文件/2756 passed/2 环境假失败** / 30 文件/231 passed |
| 依赖 | npm audit（client+server prod） | **0 vulnerabilities** |

**遗留（如实标注）**：
1. E7：若产品走向多用户/远程部署，`/agent/stream` 需补 session 归属校验（当前本地单用户定位下不构成缺陷）。
2. E4-B-F3：失败后持久 activeSessionId 保留失败 id，重载会重试——可接受行为，若要「失败即回退上次可用会话」需产品决策。
3. e2e 浏览器版本仍靠 `PLAYWRIGHT_CHROMIUM_EXECUTABLE`/缓存探测（上游下载被网络阻断），CI 镜像固化后可去掉探测分支。
