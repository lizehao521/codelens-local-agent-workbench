# A-52 / A-53 裁决报告：双开 toolCalls=0 的真根因与修复

- 日期：2026-12-03
- 触发：用户质疑「不应该呀，检查一下」——不接受 D-52⑦「模型不触发工具」的结论
- 结论：**D-52⑦ 归因错误，作废**。模型完全正常；是三处服务端/环境真 bug 叠加
- 影响面：本轮 14 份派单记录 toolCalls 全为 0；此前所有「双开复核」实际未读源码

---

## 1. 证据链（先证伪「模型不会调用工具」）

| 实验 | 结果 | 结论 |
|---|---|---|
| 直连 NIM 非流式 + tools | `finish_reason=tool_calls`，返回 `fs_read` 调用 + reasoning 81 tok | 模型支持 |
| 直连 NIM 流式 + tools | delta 含 `tool_calls`，`finish_reason=tool_calls` | 流式也支持 |
| 14 份派单 summary | **toolCalls 全部为 0**（a17-A/B、a17-review、a121-review、a13-review、wiring-review 等） | 系统性，非单次随机 |
| 修复前派单 usage | `promptTokens=1318` | 仅 system+任务书；tools schema 根本没进请求 |
| 修复后同任务 | `promptTokens=90537`、toolCalls=8 | tools 已进请求 |

## 2. 三处根因

### 根因 A：显式 native 静默丢弃 tools（`channel-router.service.ts`）

```
capabilitiesFor('nvidia').nativeTools = false   // Nemotron 的保守默认
        ↓
decide('native') 直接 return { channel:'native', capabilities }   // 不探测、不纠正
        ↓
buildChatBody: if (tools?.length && caps?.nativeTools !== false)   // 条件不成立
        ↓
请求体没有 tools → 模型只能输出「让我读文件」→ finishReason=stop, toolCalls=0
```

### 根因 B：probe supported 后返回探测前快照

`decide` 开头取一次 `resolveCapabilities()`；`probe()` 落库 supported 后，`decide` 仍返回那份**探测前**快照 → auto 首跑探测成功仍不发 tools，探测白做。

### 根因 C：沙箱根错位（环境）

`SANDBOX_ROOT` 默认 `server/workspace`（只有 eval/acct-data），源码不可读。工具通了也读不到仓库代码。

## 3. 修复清单

| 文件 | 改动 |
|---|---|
| `src/services/agent/channel-router.service.ts` | cached 分支改用 `resolveCapabilities` 为唯一合并口径；probe supported/unsupported 返回 `{ ...caps, nativeTools }`；`decide('native')` 强制 true 并补 known-unsupported 告警；supports/unsupported/cancelled 统一用 `probe.capabilities`；`shouldDegrade` 补「参数名在前」措辞 |
| `src/services/agent/convergence-detector.ts` | 新增 `digestToolArgs`（key 排序稳定序列化）；`buildRoundSignature` 纳入 `argsDigest` |
| `src/types/run-state.ts` | `RunToolRecord.argsDigest?: string` |
| `src/services/agent/agent-loop.service.ts` | 887 行同行写入 `argsDigest`（零增行，守 1549/1550） |

判据：`candidates/a52-native-tools-capability.guard.candidate.ts`（11 tests）、`candidates/a53-convergence-arg-progress.guard.candidate.ts`（6 tests），均红→绿，按红线**未入 CI 入口**。

## 4. 双开真复核 finding 与裁决

修复后 A/B 各自读完全文 219 行，交出带行号的 finding。两端一致处全部接受。

| # | 级别 | finding（A/B 一致） | 裁决 | 落地 |
|---|---|---|---|---|
| F-1 | P1 | cached 分支只合并 nativeTools，丢 contextWindow 等缓存字段 | 接受 | 改用 `resolveCapabilities` 为底 |
| F-2 | P1 | decide unsupported 分支返回探测前快照，react+nativeTools=true 自相矛盾 | 接受 | 改返 `probe.capabilities` |
| F-3 | P1 | 显式 native 兜底全靠 shouldDegrade 正则，漏判常见 400/422 措辞 | 部分接受 | 补 4 种措辞；**不放宽**到「4xx 即降级」（A31-A-3 防误降级） |
| F-4 | P2 | cancelled 分支 `?? capabilities` 是死代码 | 接受 | 删除 |
| F-6 | P2 | cached 不校验 probe_status 与 supports_function_calling 一致性 | 接受 | 统一由 resolveCapabilities 折算 |
| F-7 | P2 | native + 已知 unsupported 无 degradedReason | 接受 | 补可观测告警 |
| F-8 | P1 | 第二轮：`does not support tool calling`（否定词在前）不匹配；`tool_choice is not supported` 也不匹配 | 接受 | 补两条能力否定措辞，并用反向护栏确认不误伤 `tool result references unknown call` |
| — | — | 「降级后 capabilities.nativeTools 未翻转会继续带 tools」 | **驳回** | react 通道走 `renderToolCatalogue`，不读 nativeTools |

> 修复 F-3 时首版正则过宽，误伤 `invalid tool_use_id: tool result...`，被 CI `a31-dual-channel` 判据当场抓红；收紧为 `\btools\b` 后复绿。finding 已全部固化为 a52 判据回归护栏。

## 5. 验证矩阵

| 检查 | 结果 |
|---|---|
| typecheck | 0 错误 |
| 候选判据（a52 + a53 + wiring） | **28/28** |
| CI 判据通道 | **26 文件 / 183 passed** |
| 受影响测试（probe/cancel/convergence/e2e） | **36/36** |
| 全量回归 | **283 文件 / 2702 passed / 2 failed**（=已复验的 root 权限环境假失败） |
| 端到端（修复前 → 后） | toolCalls 0 → 8 / 7；promptTokens 1318 → 90537 / 92481 |
| 双开复核 | v3 真读全文并出 finding（v1/v2 因收敛误杀正文为空） |

## 6. 待办 / 阻塞

1. `a52` / `a53` / `a121-a13-wiring` 三个候选判据 promote 进 CI 入口需单独授权（红线）。
2. `shouldDegrade` 若要做到「看 HTTP status/body 结构」需改调用点传结构化错误，超出本轮范围，记为后续候选。
3. 全量 2 条 code-review 假失败需非 root 环境跑（D-52 已用 user(uid=1001) 复验 25/25 全绿）。
4. 所有产物在分支 `rsi-pi-inkling-20261203`，**未推送**。
