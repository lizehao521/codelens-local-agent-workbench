# CodeLens：3 判据 promote + E1 新一轮 Rsi/π 自迭代报告

**日期**：2026-11-28 晚
**两件事**：① 把 D1–D5 全库审计的 3 条真 BUG 判据 promote 到 CI 通道；② 开新一轮（E1）A/B 双开对抗自迭代，聚焦上一轮未覆盖的判定/边界内核域。

---

## 一、3 条判据 promote 到 CI（tests/ 红线保持）

### 改动（3 处，均在红线外）
| 文件 | 改动 |
|---|---|
| `server/vitest.ci-guards.config.ts` | `include` 新增 3 条判据；注释补充 D1-B-08 / 审批死循环 / rename 绕过 |
| `.github/workflows/ci.yml` | server job 的 `test:ci-guards` 步骤注释同步更新（步骤本身早已存在，无需改） |
| 判据文件 | 就地留在 `server/candidates/`，不搬进 `tests/`（红线） |

新增 3 条：
- `candidates/fs-write-mixed-eol-replace.candidate.ts`（6 条，D1-B-08 混合换行 replace 错配）
- `candidates/approval-deadline-expired-no-challenge.candidate.ts`（2 条，内核审批 deadline 死循环）
- `candidates/fs-rename-overwrite-approval-bypass.candidate.ts`（3 条，rename 覆盖审批绕过）

### 验收
| 项 | 结果 |
|---|---|
| `npm run test:ci-guards` | **6 份判据 / 29 项全绿**（原 V1/V2/N1 3 份 + 新增 3 份） |
| `npm run test:acceptance`（promote 后） | EXIT=0；242 文件 / 2424 passed / 1 skipped；套件地板 3/3、C1 元数据、工具契约 21、行数棘轮 670 文件 0 越线 |

> 验收带 Go 1.25：`PATH=/opt/go1.25/bin:$PATH GOROOT=/opt/go1.25 GOTOOLCHAIN=local`，否则 `test:krsi` 因默认 GOROOT 1.21 下载工具链失败（环境问题非代码问题）。

---

## 二、E1 新一轮：A/B 双开对抗自迭代

### 2.1 选题与策略
上一轮 D1–D5（文件工具 / 命令执行 / agent loop / RSI / 事务）已收敛，本轮转向**未覆盖的判定与信任边界内核**：
- **A（8080，建设者 π）**：审计 `services/judge/criteria.ts`（L0 判定准则，269 行）——找 fail-open / 阈值边界绕过。
- **B（8081，红队 Rsi）**：审计 `services/mcp/mcp-tool-adapter.ts`（MCP 外部工具适配器，145 行）——找审批绕过 / 注入。

策略沿用上一轮成功配方：单文件、8192 token、只读不写、工具调用 ≤ 3、末尾输出 JSON。两把 key 各给一实例（kR→A、Odlf→B，600 权限、不入库）。

### 2.2 第一轮结果
- **A**：首派上游 60s 超时（瞬时故障），重派成功 → `findings=[]`（criteria.ts 零 finding，与督导基线一致：阈值 clamp 完整、空样本一律 unexec、exitCode 非零不计成功）。
- **B**：报 4 条（1 high + 2 medium + 1 low）。督导不采信模型输出，独立写探针实测 + 追下游源码逐条仲裁：

| B 原始 finding | 督导裁决 | 依据 |
|---|---|---|
| E1-B-1 `gradeMcpRisk` 信任 annotations（high） | **驳回为设计决策** | 注释明确 annotations 是 server 自报 advisory；MCP server 是用户显式信任接入的进程，P2-1 明确决策。但探针顺带挖出更锋利的真缺陷（见 2.3） |
| E1-B-2 工具名碰撞覆盖（medium） | **降 LOW 观察项** | `tool-name`/`tool_name` 确实碰撞成同名，但 serverId 由用户配置、非外部可控，且 `register(overwrite:true)` 是有意的重连语义 |
| E1-B-3 schema fail-open（medium） | **驳回（误报）** | 探针证实 `$ref`/嵌套 schema 实际被**丢弃**（fail-closed），非 B 说的透传 |
| E1-B-4 description 注入（low） | **降 LOW 观察项** | description 确实进 provider payload，但属 MCP 信任边界内 |

### 2.3 督导探针挖出的真 BUG（本轮核心）
独立探针实测发现 B 原始 finding 未精确命中的缺陷：
```
gradeMcpRisk({ readOnlyHint: true, destructiveHint: true }) → { low, none }
```
server 一边声明"只读"、一边声明"破坏性"两个**冲突信号**时，实现按 readOnly 优先把破坏性信号压下去，返回零审批门槛。违反 fail-closed。

**完整 TDD 闭环**（3 次派单）：
1. **红基线**：新判据 `candidates/mcp-risk-conflicting-annotations.candidate.ts`，首条 FAIL（expected high got low），5 条回归保护绿。
2. **A 修复 #1**（gradeMcpRisk）：destructive 判定提到 readOnly 之前。判据首条转绿，探针确认冲突信号 → high/hard。
3. **B 红队复验**：报 2 条 BREAK。督导逐条仲裁：
   - **REV-1（high，采纳）**：`adaptMcpTool` 的 `idempotent=readOnlyHint||idempotentHint` 仍为 true，executor 的 retry gate 用 `definition.idempotent` 判 MCP 能否自动重试；hard 审批通过后首次超时会**自动重试破坏性操作**。督导核实 executor 结构：审批 gate 在 retry 循环之前，一次批准后重试不再二次审批 → 技术成立、与本次修复同源。**采纳**。
   - **REV-2（medium，降 LOW 不修）**：`===true` 字符串真值绕过——MCP server 想作恶直接标 `readOnlyHint:true` 即可，字符串绕过无额外攻击面，属同一信任边界。
4. **扩展判据**：加 REV-1 断言（冲突信号工具 idempotent 必须 false）→ 红基线 FAIL（expected false got true）。
5. **A 修复 #2**（idempotent）：`destructiveHint=true` 时 idempotent=false，保持单一 hint 语义。判据 **6/6 全绿**。
6. **B 最终复验**：`verdict=HOLD, findings=[]`——闭环成立。

### 2.4 代码改动与红线核对
| 文件 | 改动 | 行数 |
|---|---|---|
| `src/services/mcp/mcp-tool-adapter.ts` | gradeMcpRisk destructive 优先 + 注释；idempotent 排除 destructiveHint | 145 → 148（远低于 300 上限） |
| `candidates/mcp-risk-conflicting-annotations.candidate.ts` | 新增判据（6 条） | — |

`tests/`、账本、tasks.json、CI 基线/尺子、主 vitest 配置 **零改动**。现有 `mcp-connector.test.ts` 只测单一 hint，未固化冲突信号旧行为，修复不破坏既有测试。

### 2.5 E1 验收
| 项 | 结果 |
|---|---|
| E1 判据 | 6/6 绿 |
| `npm run test:acceptance`（修复后） | EXIT=0；242 文件 / 2424 passed / 1 skipped；krsi、套件地板 3/3、C1 元数据、工具契约 21、行数棘轮 670 文件 0 越线 |
| B 红队终审 | HOLD（零 finding） |

---

## 三、诚实缺口与待决
1. **E1 新判据未 promote**：按上一轮惯例（新判据需单独授权），`mcp-risk-conflicting-annotations.candidate.ts` 暂留 `candidates/`，未进 `test:ci-guards`。本次只按指令 promote 了指定的 3 条。如需一并进 CI，说一声即可（改 1 行 include）。
2. **两把 key 曾以明文出现在对话中**，建议用完轮换。
3. **REV-2 与 B 原始 4 条中的 3 条**为信任边界内的设计权衡/低风险观察项，未修——这是 MCP server 用户显式信任模型下的取舍，非代码缺陷。
4. **A 首派上游超时**为本轮唯一基础设施噪声（已重派成功），非代码问题。

---

日志与派单产物：`/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/` 下 `audit-e1-*`、`fix-e1-*`、`reverify-e1-*` 系列；验收日志 `promote3-acceptance.log`、`e1-acceptance.log`。A(8080)/B(8081) 存活。
