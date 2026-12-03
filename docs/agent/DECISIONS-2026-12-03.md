# 治理决策（2026-12-03）

> 目的：给 P2-5/P2-6 与外部环境项留下明确的 **descope / 归属 / 恢复条件**，避免把「未落地」误当成「漏做」，也避免在无产品输入时单方面改架构。

## D-01 A-12 单调接受护栏

- **决定**：本轮 **descope（不落地）**，保持 `server/candidates/a121-monotonic-accept.candidate.ts` 候选态。
- **理由**：落地需要「留出集影子评估数据 + 产品接受阈值 + 可回滚快照」三个输入；无数据时强行改 π 接受路径没有安全默认。
- **已完成**：候选纯函数自测 `scripts/check-a12-candidate.mjs` **10/10 PASS**（根与 server 两处 cwd）。
- **恢复条件**：产品给出接受阈值与留出集；架构确认回滚快照落点；单独立项为 D2/D4。
- **归属**：Product / Architecture（非本轮 Agent 可单方面决定）。

## D-02 A-13 会话编排 / 资源记忆架构

- **决定**：本轮 **descope（不落地）**，保持候选态；评估文档为 `docs/agent/A13-ARCHITECTURE-EVALUATION.md`。
- **理由**：Thread/Turn/Item、Resource Loader、三层记忆治理是架构级改造，涉及恢复语义与并发边界；无产品/架构决策时落地风险不可控。
- **恢复条件**：按评估文档方案 B 分阶段（先 retention 接线，再谱系/编排）；每阶段必须有开关与回滚。
- **归属**：Product / Architecture。

## D-03 8080 运行态

- **决定**：不擅自重启 8080（外部进程持久化动作需用户确认）。
- **现状**：8080 = 2.32 / 25 工具；源码 = 2.38 / 28 工具。28 工具已在 8099 源码临时实例验证（health 2.38 / 28 tools / tool-contract PASS）。
- **恢复条件**：用户/运维在合适窗口重启 8080；重启后跑 `CODELENS_API=http://127.0.0.1:8080 npm run check:tool-contract`。
- **归属**：用户 / 运维。

## D-04 KRsi / Go 工具链

- **决定**：`test:krsi` 保持 **UNEXEC**，不伪造通过。
- **现状**：PATH 与常见路径均无 Go；`npm run test:acceptance` 因此 exit 2，其前 typecheck + vitest 已通过。
- **恢复条件**：安装 Go 并将其 bin 加入 PATH，或设置 `GO_BIN`；随后重跑 `npm run test:acceptance`。
- **归属**：环境 / 用户。

## D-05 本地 e2e

- **决定**：Windows 本地无 bash、WSL 未装发行版；不把 CI workflow 当成已执行。
- **替代**：用 `client/playwright.config.ts` 的 8124 独立服务 + 本地 Chromium 跑真实浏览器 e2e；CI 仍保留 `.github/workflows/e2e.yml`。
- **结果**：`npm run build` exit 0；`cd client && npx playwright test` **3/3 passed**（Tab 草稿、插件右栏、RSI 雷达）。详见 `docs/agent/E2E-2026-12-03.md`。
- **仍 UNEXEC**：`bash scripts/e2e.sh` 的 HTTP 断言子集（无 bash/WSL 发行版），由 CI workflow 承载。

## D-06 retention-policy-wiring

- **决定**：本轮 RSI **descope**，不把 `retention-policy` 接入 ContextManager。
- **理由**：AC-09 的 L3 固定 6 轮尾窗是既有契约；tier/trust/pinned 的运行时映射会改变上下文语义，需要产品决策。当前保留纯策略库 + 10/10 判据作为未来接线基础。
- **恢复条件**：产品确认 tier/trust/pinned 规则与开关；以默认关闭方式接入 ContextManager，并补「关闭时现有行为逐字节不变」判据。
- **归属**：Product / Architecture。

## 结论

- P2-5/P2-6 是 **descope**，不是失败；恢复条件与归属已写明。
- retention-policy-wiring 同样 descope；当前不改变上下文行为。
- 8080/Go/e2e 是外部/环境项；已给出责任人与复跑命令。
- 本决策不改变已交付代码与判据。