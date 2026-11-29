# A-4.2 裁决报告 · L2 Sessions Controller（路由四段：controller 层）

> 轮次：A-4.2（架构分层自底向上，L2 API 代理层第二轮）
> 目标：`server/src/controllers/sessions.controller.ts`（259 行，CRUD + 恢复码 + 跨浏览器恢复）
> 模式：督导静态审计发现 → 写真探针红基线 → 修复 → 复验 → 全量验收 → 推送
> 说明：本轮 A/B 零工具派单聚焦中间件链（A-4.1），本条为督导审计 controller 层时的独立发现，按同一闭环处置。

## 一、发现：恢复码重生端点缺失设备归属校验（A42-1，P1）

### 现象
- `regenerateRecoveryCode`（controller:105）是**唯一**没调 `assertOwned` 的会话级端点。
- 对比：`detail` / `usage` / `exportMarkdown` / `patch` / `remove` 全部在取到 session 后调用 `this.assertOwned(session, req)`（AUDIT-018 设备归属闸）。
- 追调用方：`RecoveryService.regenerate(sessionId)`（recovery.service.ts:48）**自身无鉴权**——只查 session 存在就 setRecoveryCode 并把新码返回。
- 路由 `POST /api/v1/sessions/:id/recovery-code`（sessions.routes.ts:11）无任何鉴权中间件，仅依赖 controller 的 assertOwned。

### 危害
知道某会话 UUID（从分享链接、日志、浏览器历史泄露）但**没有设备令牌**的攻击者，可直接调用该端点：
1. 重生该会话的恢复码，新码明文返回给攻击者；
2. 攻击者拿新码 + 自己的 deviceToken 调 `/sessions/recover`，`recover()` 会 `rebindDevice` 到攻击者设备——**会话被接管**。
- 这使 AUDIT-018 的设备隔离形同虚设：其它端点挡住匿名访问，但这个端点开着后门。

### 写真探针红基线
- `candidates/a42-session-regen-auth.candidate.ts`：
  - A42-1「无令牌重生必须 403」→ 修复前重生成功（无 403）→ **FAIL**
  - A42-1b「错误令牌重生必须 403」→ **FAIL**
  - 回归「正确令牌重生成功」→ PASS
- 红基线 **2 FAIL + 1 PASS**。

## 二、修复

在 `regenerateRecoveryCode` 里补上与同构端点一致的归属校验：
```ts
const session = this.sessions.get(params.data.id);
if (!session) throw new AppError('SESSION_NOT_FOUND', ...);
this.assertOwned(session, req);   // ← 新增
const recoveryCode = this.recovery.regenerate(params.data.id);
```
- 复用既有 `assertOwned`（空哈希历史会话放行的兼容逻辑不变）。
- 复验：3/3 全绿；行数 259→266（≤300，无 ceiling 约束，未动尺子）。

## 三、全量验收（EXIT=0）

- 242 测试文件 / 2423 passed / 1 skipped
- krsi 10/10、套件地板 3/3、工具契约 21、行数棘轮 670 文件 0 越线
- typecheck 通过；红线 `tests/`、账本、tasks.json、CI 基线/尺子零改动

## 四、推送

- commit：`fix(audit-a4.2): 会话恢复码重生补设备归属校验 + 判据（L2 controller）`
- 仅含 2 文件：`sessions.controller.ts` + `a42-session-regen-auth.candidate.ts`

## 五、说明

- A-4.1（中间件链）为零真 bug 轮，见 `codelens-a41-verdict.md`。
- 本轮 A42-1 是 controller 层的真授权缺口，与 A-4.1 同属 L2，合并计入 L2 进度。

> 下一步：L2 继续审计其余 controller（judge/plugins/rsi 系列）与 routes→services→repositories 四段。
