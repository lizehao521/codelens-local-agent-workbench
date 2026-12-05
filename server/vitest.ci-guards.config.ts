import { defineConfig } from 'vitest/config';

/**
 * CI 判据通道 · 对抗反向断言：
 *   - 收敛判定 V1/V2/N1（M1/M2 自迭代）
 *   - D1-B-08 混合换行 replace、内核审批 deadline 死循环、rename 覆盖审批绕过（全库审计三真 BUG）
 *   - E1：MCP annotations 冲突信号 fail-closed（新一轮双开，含 REV-1 idempotent 一致性）
 *
 * 为什么单独一份配置，而不是并进 vitest.config.ts：
 *   - 主配置的 exclude 含 `candidates/**`，且有 tests/self-upgrade/judge-draft-isolation.test.ts
 *     把这个 exclude 钉成判据。草稿判据进主回归会破坏「未派单判据不得进全量回归」的约束。
 *   - 用户要求 tests/ 红线留着：判据不搬进 tests/self-upgrade/，就地留在 candidates/ 执行。
 *   - 于是开一条独立通道：只 include 本判据、exclude 里不放 candidates/**，
 *     由 package.json 的 test:ci-guards 调用，CI 里作为独立一步跑。
 *
 * 判据内容若有第二份（搬进 tests/），必须删掉本通道指向的这份，避免同一断言跑两遍、口径分叉。
 */
export default defineConfig({
  test: {
    include: [
      'candidates/convergence-blind-to-failure-loops.candidate.ts',
      'candidates/convergence-threshold-one.candidate.ts',
      'candidates/convergence-m2-lastchanged.candidate.ts',
      // R2 递回归：JSON Pointer 工具面完整守护（数组索引 + 原型链继承属性）
      // json-pointer-prototype-pollution 锁住 /toString、/__proto__ 不得命中 Object.prototype（安全缺口）
      'candidates/json-pointer-array-index.candidate.ts',
      'candidates/json-pointer-prototype-pollution.candidate.ts',
      // 全库审计三真 BUG 的回归判据（A 修复后 B 红队复验通过）
      'candidates/fs-write-mixed-eol-replace.candidate.ts',
      'candidates/approval-deadline-expired-no-challenge.candidate.ts',
      'candidates/fs-rename-overwrite-approval-bypass.candidate.ts',
      // E1 新一轮：MCP annotations 冲突信号 fail-closed（含 REV-1 idempotent 一致性）
      'candidates/mcp-risk-conflicting-annotations.candidate.ts',
      // A-1~A-6 全库审计修复判据（D-03 用户授权 promote；督导实测 14 条全绿 67 tests，
      // 追调用方确认均为「修过真 bug 的回归防线」，非观察/一次性诊断。只加执行入口，不改判据内容/阈值）
      'candidates/a1-parser-and-preview.candidate.ts',
      // a21-datalayer-contracts.candidate.ts 从未随 2.75.0 提交落盘（git 全历史为空），
      // 属孤儿 include：vitest glob 不匹配会静默跳过，名义在 CI 实际未运行。
      // 维护监控巡检检出后移除该悬空引用；若将来补判据文件再恢复此行。
      'candidates/a22-provider-adapter.candidate.ts',
      'candidates/a23-mcp-client.candidate.ts',
      'candidates/a31-dual-channel.candidate.ts',
      'candidates/a32-context-resilience.candidate.ts',
      'candidates/a33-tool-gateway.candidate.ts',
      'candidates/a33-tool-registry.candidate.ts',
      'candidates/a34-executor-abort.candidate.ts',
      'candidates/a35-agentloop-created-files.candidate.ts',
      'candidates/a42-session-regen-auth.candidate.ts',
      'candidates/a43-deep-judge-baseurl.candidate.ts',
      'candidates/a43-recovery-scan.candidate.ts',
      'candidates/a64-ratelimit-lock-owner.candidate.ts',
      // A-14 权限契约治理层落地判据（用户授权 promote：契约内核/委托/决策/审计/撤销登记簿/gateway 叠加）
      'candidates/a14-permission-contract.guard.candidate.ts',
      // A-15 预算守卫自治落地判据（用户授权 promote：内核/装配层 B-F1~F5/gateway 叠加）
      'candidates/a15-budget-guard.guard.candidate.ts',
      // A-16 输出续写维修判据（用户授权改 src 三处：schema 容器上限/预算自适应不降档/agent-loop 截断续写）
      'candidates/a16-output-continuation.guard.candidate.ts',
      // A-17 空正文续写判据（reasoning 烧光致正文空时走纯放大重跑、不落空锚点）
      'candidates/a17-empty-text-continuation.guard.candidate.ts',
      // A-121 单调接受护栏落地判据（最高授权 promote：src 正式模块 + CI；纯函数可选 gate）
      'candidates/a121-monotonic-accept.guard.candidate.ts',
      // A-13 架构分层骨架落地判据（最高授权 promote：orchestration + resource-memory 双模块 + CI）
      'candidates/a13-architecture.guard.candidate.ts',
      // A-52 native 工具能力链判据（cached/supported/unsupported 分支口径 + 降级措辞反向护栏）
      'candidates/a52-native-tools-capability.guard.candidate.ts',
      // A-53 收敛误杀判据（分段续读算进展：签名纳入 argsDigest）
      'candidates/a53-convergence-arg-progress.guard.candidate.ts',
      // A-121/A-13 真实调用点接线判据（单调门 + DAG/资源装配层）
      'candidates/a121-a13-wiring.guard.candidate.ts',
      // C3 跨代两阶段对账（π' 先采纳、跨代判决 not_improved/refused → 回滚）
      'candidates/c3-crossgen-rollback.guard.candidate.ts',
      // P1 π' 独立评估观测阶段（heldout 打分器/落库/fail-open，最高授权 promote）
      'candidates/heldout-shadow.guard.candidate.ts',
      // P2 π' 独立评估拦截阶段（钉住版本探针执行器 + heldout reject → 回滚）
      'candidates/heldout-p2-intercept.guard.candidate.ts',
      // G1/G2/G3：A.4 窗口率降级 + 有 key 探针口映射 + 探针轮换
      'candidates/heldout-g1-g3.guard.candidate.ts',
      // 本体内核架构扩散全栈工程递回归（2026-12-05）：缺口已修复、判据写真全绿，
      // 接入 CI 常驻防回潮。code.search 空白 pattern 保留 + fs.glob 深目录软上限不静默截断。
      'candidates/code-search-pattern-trim.candidate.ts',
      'candidates/glob-depth-silent-truncate.candidate.ts',
      // kill-process-tree 阻塞点根治：进程死亡判决模块守卫（信号预判僵尸 + PID 复用指纹 + 治理配置默认值）
      'candidates/process-death-verdict.guard.candidate.ts',
      // R3 本体内核架构扩散全栈工程递回归（2026-12-05）：8 条已验证为绿的全栈防线候选接入受守护 CI 通道。
      // 判定依据（CodeLens R3 自主复核 PASS）：生产缺口均已修复、candidate 与 judge test 双通道全绿，
      // 但此前仅在非全绿的主套件 judge test 中存在，维护监控不覆盖。接入后 CI 常驻防回潮。
      // 双份共存遵循 R2 json-pointer-array-index 先例（CI candidate + 主套件 judge test 同时保留）。
      // 全栈面：审批安全(hmac) / fs.read 截断 / 全量测试闸 / glob 零深度 / JSON 修复 / rsi.exec / SSE 帧 / 大文本 diff。
      'candidates/approval-token-pipe-delimiter.candidate.ts',
      'candidates/fs-read-keyword-truncated-false-positive.candidate.ts',
      'candidates/full-test-guard-miss-dash-run.candidate.ts',
      'candidates/glob-doublestar-zero-depth.candidate.ts',
      'candidates/json-repair-truncated-trailing-comma.candidate.ts',
      'candidates/rsi-exec-tool-unapproval.candidate.ts',
      'candidates/sse-event-undefined-data-frame.candidate.ts',
      'candidates/text-diff-large-identical-false.candidate.ts',
    ],
    // 刻意不含 'candidates/**' —— 本通道的目的就是执行 candidates 下的判据。
    exclude: ['**/node_modules/**', '**/.git/**', '**/dist/**', 'workspace/**'],
    maxWorkers: 1,
    testTimeout: 30_000,
  },
});
