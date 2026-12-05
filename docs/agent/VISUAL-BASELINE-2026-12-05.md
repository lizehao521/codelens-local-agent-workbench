# 视觉回归基线试点（2026-12-05）

> 状态：**adopt-gated-pilot**（决策见 `RSI-PI-LEGACY-DECISIONS-2026-12-05.md` 第 2 项）——单页面、门控、默认不启用；同机二次运行 0 diff；**不自动接 push/PR 主 CI**。
> 门控：spec 内 `test.skip(!process.env.CODELENS_VISUAL_PIXEL, …)`；不带 env → 1 skipped/exit 0，带 `CODELENS_VISUAL_PIXEL=1` → 1 passed。
> 依据：`RSI-PI-LEGACY-PLAN-2026-12-05.md` C3「先给工具链方案 + 试点 1 个稳定页面，不录全量基线」；Codelens 8080 决策 adopt-gated-pilot，原试点产物从 `docs/agent/artifacts/pixel-pilot/` 按字节恢复到 `client/e2e/`（同名快照 126,407 B 一致）。
> 相关文件：`client/e2e/visual.spec.ts`、`client/e2e/visual.spec.ts-snapshots/home-initial-win32.png`。

## 1. 试点范围

- 仅 `/` 首页初始态（首屏），视口 1440x900；
- 不做弹窗、不做交互态、不做全量页面基线；
- 用例内统一 `reducedMotion: 'reduce'`，注入禁用 animation/transition/caret 的样式，并等 `document.fonts.ready`；
- 断言 `toHaveScreenshot('home-initial.png', { maxDiffPixels: 0, animations: 'disabled', caret: 'hide' })`。

## 2. 基线位置

- Playwright 默认快照模板：`client/e2e/visual.spec.ts-snapshots/home-initial-<platform>.png`；
- 本机为 Windows：`home-initial-win32.png`（126,407 B）；
- **不改** `client/playwright.config.ts`（保持默认 `snapshotPathTemplate`），避免为试点引入配置漂移。

## 3. 启用与更新命令

**启用门控（默认关闭）**：spec 内 `test.skip(!process.env.CODELENS_VISUAL_PIXEL, '视觉基线未启用：设 CODELENS_VISUAL_PIXEL=1 运行')`。
- 不带 env（默认）：本文件 1 skipped、exit 0；主 e2e（`ui.spec.ts` / `policy-versions.spec.ts`）照常跑，不受影响。
- 带 env 启用：`CODELENS_VISUAL_PIXEL=1 npx playwright test e2e/visual.spec.ts`（Windows 可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定 chrome 路径）。

**更新基线**（有意改首页样式时，人工复核后）：

```bash
cd client
CODELENS_VISUAL_PIXEL=1 npx playwright test visual.spec.ts --update-snapshots
# 复核二次 0 diff：
CODELENS_VISUAL_PIXEL=1 npx playwright test visual.spec.ts
```

注意：过滤器相对 `testDir`（`./e2e`），应写 `visual.spec.ts`，不要写 `e2e/visual.spec.ts`（个别 Playwright 版本亦接受后者，二者等价）。禁止「随手 update 掩盖退化」，新快照须人复核确为期望样式。

## 4. 容差口径

- 同机复跑：`maxDiffPixels: 0`（本轮实测 0 diff）；
- 跨机 / CI：字体（FOIT/FOUT）、GPU、DPR、窗口装饰会产生像素漂移；若要进 CI，需容器化固定字体与视口，并把容差与 `maxDiffPixels` 一起版本化。**本轮不解决跨机问题。**

## 5. 与 file-size 棘轮的关系

- `scripts/check-file-size.mjs` 只扫代码文件与既有扫描根（`server/src`、`client/src`、`server/scripts`、`server/tests`、`client/tests`）；
- PNG 基线不计入行数；`client/e2e/visual.spec.ts` 仅 38 行，不进棘轮扫描根，不设 ceiling 抬升。

## 6. CI 边界（明确）

- **本轮不接入 CI 门禁**：`ci.yml` 未增加截图 job；
- CI 接入与 e2e/探针/围栏的缺口统一归 `ci-e2e-fence-gap`（C4 草案），由人决定是否启用。

## 7. 实跑读数

**2026-12-05 复核（adopt-gated-pilot 决策轮，本轮实跑）**：

| 场景 | 命令要点 | 结果 |
|---|---|---|
| 不带 env（默认门控） | `npx playwright test e2e/visual.spec.ts`（无 `CODELENS_VISUAL_PIXEL`） | **1 skipped，exit 0** |
| 带 env 启用 | `CODELENS_VISUAL_PIXEL=1 npx playwright test e2e/visual.spec.ts` | **1 passed（2.0s），exit 0** |
| 主 e2e 默认不受影响 | `npx playwright test`（整个 `e2e/`，无 env） | **4 passed + 1 skipped（visual），exit 0** |

**首次生成/二次复跑（历史，守护者复核）**：

| 步骤 | 结果 |
|---|---|
| 首次生成基线 `--update-snapshots` | **1 passed (10.5s)**，写出 126,407 B |
| 二次运行（不带 update） | **1 passed (8.8s)，0 diff** |
| 二次运行原始日志 | `docs/agent/artifacts/visual-baseline-run2-verified.log` |
| 基线复现性 | 两次生成体积一致（126,407 B），同机渲染稳定 |

## 8. 遗留与教训

- 跨机渲染差异未解决；基线文件未纳入 git 跟踪决策（当前在 `client/e2e/`，需确认 `.gitignore` 是否忽略 PNG）。
- **C3b 破坏性清理事件**：该轮 Agent 在「清理 stray 目录」时删除了 `client/e2e/visual.spec.ts`、基线 PNG 与仓库根临时派单脚本；守护者已重建 spec、重新生成基线并复跑通过。后续派单一律加「禁止删除/清理任何文件」硬约束。