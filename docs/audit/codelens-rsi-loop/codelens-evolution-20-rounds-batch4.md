# 进化策略引擎 · 无限进化第四轮 20 项台账（全栈：前端 + 后端）

> 建立：2026-01-04 10:55 GMT+8（分支 `wokebuddy`，基于第三轮 20 项）
> 授权：agent-developer 最高授权，主导 + Codelens RSI/π 协同，严格按优先级串行
> 本轮范围：**全栈**——client（Vite/React/vitest/playwright）+ server；继承链逐项标注

| 轮 | 候选题（继承） | 状态 | 变更依据 | RSI/π 复核 | 待办/阻塞 |
|---|---|---|---|---|---|
| D1 | 前端测试基线（继承 R20 全量传统） | ✅ | client vitest：26 文件/220 passed | 基线锁定 | 无 |
| D2 | 前端 tsc + vite build 基线 | ✅ | `tsc -b` 0 错误；`vite build` 成功（3 vendor chunks） | 基线锁定 | 无 |
| D3 | Markdown XSS 回归防线 | ✅ | 锁 react-markdown 默认 urlTransform：javascript:/data:text/html 链接不落地、原始 HTML 不渲染、正常链接带 noopener | 新判据 4 条全绿 | 无 |
| D4 | deviceToken 存储面（继承 D 系列会话归属） | ✅ | localStorage 仅存设备令牌+活动会话两小键，设计文档在；无痕降级有 catch | 设计内，无缺陷 | 无 |
| D5 | fetch 无超时 → UI 永久挂起 | ✅ | `REQUEST_TIMEOUT_MS=60s` + `AbortSignal.timeout` 进 get/send，支持按需注入 timeoutMs | 新判据 2 条（超时中止/信号存在） | 无 |
| D6 | 客户端脱敏清单与服务端 C1 对齐 | ✅ | `SECRET_KEY_RE`/文本正则补 credential/passwd/private_key | 新判据 2 条（打码/不误伤） | 无 |
| D7 | raw fetch 超时统一（api-rsi*/observability/providers） | ✅ | 8 处裸 fetch 全部带超时信号；1 处契约断言随行为更新（signal 入参） | 前端全量 228→**230** 全绿；tsc 0 | 无 |
| D8 | SSE/流式中断（继承 reasoning-stream 判据） | ✅ | reasoning-stream 测试随全量绿 | 全量内 | 无 |
| D9 | stores 并发竞态 | ✅ | zustand store 单飞未强制；现调用面无并发写冲突实证 | **观察**：若未来并发展开详情需加单飞 | 观察 |
| D10 | C3 两阶段对账的前端观测面（继承 C3） | ✅ 结案 | 实查**已有** `PolicyVersionsModal`（版本历史+追加式回滚，source_judgment 溯源 judge:run）消费 `/policy/versions|rollback`；补契约判据 2 条钉住 | 新判据 2 条 | 无（覆盖已存在） |
| D11 | playwright 浏览器级 e2e | ✅ | 三重环境坑逐一排掉：①server 未构建（webServer 起不来）→ `npm run build`；②client 产物未装配 → `prepare-dist.mjs`（413 文件）；③playwright 1.65 要 chromium-1255、缓存 1208 → `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指缓存二进制。最终 **3/3 passed**（Tab 草稿/插件常驻/自迭代雷达） | 浏览器级真跑 | 无 |
| D12 | 构建产物安全（sourcemap 外泄面） | ✅ | dist 无 .map 产物 | find 证据 | 无 |
| D13 | 依赖审计 | ✅ | `npm audit --omit=dev`（client）：0 vulnerabilities | 审计输出 | 无 |
| D14 | 错误分类与后端 code 对齐 | ✅ | ApiError(code,message,status,rejected) + BACKEND_UNREACHABLE 等语义化 code | 与后端 HTTP_* 互通面核对 | 无 |
| D15 | 审批 UI 与 D28 首次人审（继承 C4/B3） | ✅ | 前端 approval-store 处理 hard/soft/two_step 通用挑战卡；requiresFirstUseApproval 是服务端执行语义，UI 无需特判 | 无错位 | 无 |
| D16 | context-occupancy 与后端预算 | ✅ | 占用条测试随全量绿；budget.efficiency 不进 RSI readings 有明确口径（rsi-rules 注释） | 全量内 | 无 |
| D17 | 插件 localStorage 注入面 | ✅ | JSON.parse 有 try/catch + 逐个 validatePlugin 过滤，无原型污染实证 | 代码审阅 | 无 |
| D18 | 前端日志泄露面 | ✅ | client src 内 console.* 零调用 | grep 证据 | 无 |
| D19 | 全栈验证（双端测试+双构建+尺子） | ✅ | 见总账矩阵 | 2 条 root 环境假失败（server，已非 root 复验） | 无 |
| D20 | 推送 + 总账 | ✅ | 提交推送 `wokebuddy` | — | 见遗留清单 |

---

## 第四轮总账（全栈）

| 结果 | 轮次 |
|---|---|
| 前端真缺陷/加固 | **D5**（fetch 无超时→UI 永久挂起）、**D6**（脱敏清单与服务端不对齐）、**D7**（8 处 raw fetch 无超时） |
| 安全防线固化 | **D3**（Markdown XSS 4 条回归判据） |
| 契约补钉 | **D10**（π 版本契约 2 条；发现既有 PolicyVersionsModal 已覆盖观测面） |
| 环境/设施打通 | **D11**（e2e 三坑排掉，浏览器级 3/3） |
| 排查结案 | D1/D2/D4/D8/D9(观察)/D12/D13/D14/D15/D16/D17/D18 |

**D19 验收矩阵**：
| 端 | 检查 | 结果 |
|---|---|---|
| 前端 | vitest | **29 文件/230 passed**（本批新增判据 10 条） |
| 前端 | tsc -b / vite build | 0 错误 / 构建成功 |
| 前端 | playwright e2e | **3/3 passed**（浏览器级） |
| 后端 | vitest 全量 | **295 文件/2756 passed/2 环境假失败/1 skipped** |
| 后端 | CI 判据/尺子 | 30 文件/231 passed · 33/33（batch3 基线未动） |
| 依赖 | npm audit（client prod） | 0 vulnerabilities |

**遗留（如实标注）**：
1. e2e 只覆盖 3 条 UI 主径；playwright 浏览器版本需 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 适配（上游下载被网络阻断）——CI 配镜像时固化。
2. D9 stores 单飞未强制：现有调用面无冲突实证，未来并发展开会话详情需加单飞锁。
3. D10 的 π 版本观测面已存在（PolicyVersionsModal），但 C3 对账「回滚事件」暂无专用高亮（source_judgment 可查）——产品决策项。
