# CodeLens 推演工作台

把 A-1 → A-15 的「双开对抗 / 督导仲裁 / 写真验收」Rsi/π 自迭代闭环做成可运行的全栈可视化 + 可操作系统。从纯展示型升级为可操作型：可解析入库裁决报告、生成零工具派单任务书、管理候选三态流转。

## 启动

```bash
# 后端（API :5174，node:sqlite）
cd server && npm install && PORT=5174 npx tsx src/app.ts

# 前端（:5173，/api 代理到 5174）
cd client && npm install && npm run dev
```

浏览器打开 `http://localhost:5173/`。后端首次启动自动 seed（从真实裁决产物提取的结构化数据）。

## 功能

| 视图 | 内容 |
|---|---|
| 总览看板 | 22 轮次 / 39 findings / 18 真 bug / 36 promote 判据 / 441 写真断言 / 9 commit 的统计与分布 |
| 轮次时间线 | A-1 → A-15 完整轨迹，点开看单轮详情（findings/探针/对抗） |
| 对抗矩阵 | A 攻 B / B 攻 A 逐轮 finding 数与写真确认数 |
| 写真探针 | 核心断言用例库，按分类过滤，PASS/FAIL 状态 |
| 编排状态机 | 派单→编写→对抗→仲裁→验收→推送 六阶段流水线与流转规则 |
| **可操作控制台** | ①裁决报告解析/入库 ②零工具派单任务书生成 ③候选三态单向流转 ④派单执行记录 |
| 决策日志 | D-29~D-41 需拍板/授权事项的累积记录 |

支持 URL hash 深链：`#/dashboard`、`#/timeline`、`#/duel`、`#/probe`、`#/orchestration`、`#/ops`、`#/decisions`、`#/round/A-15`。

### 可操作 API（`/api/ops/*`）

| 端点 | 能力 | 安全约束 |
|---|---|---|
| `GET /agent-runs` `/pipeline-events` `/candidates` `/health` | 执行记录/事件/候选/健康查询 | 只读 |
| `POST /parse-verdict` | 解析裁决 markdown（body `markdown` 或 `file`） | 纯函数解析，写真 18/18 |
| `POST /import-verdict` | 解析并入库为新轮次 + findings | 文件路径白名单（仅 `/workspace/codelens-*.md`） |
| `POST /build-taskbook` | 生成零工具派单任务书（角色 A/B） | 模板化输出纪律 |
| `POST /dispatch-preview` | 生成派单命令预览 | key 占位、不执行、路径白名单、拒绝危险路径 |
| `POST /candidates/:id/status` | 候选 candidate→promoted→landed | 单向棘轮，拒绝回退（409） |

> 设计红线：工作台不执行真实派单、不接受 key 注入、不让 key 落库——真实派单由督导在受控环境用 dispatch3.mjs + KEYFILE 执行，工作台仅提供可审计的操作面。

## 技术栈

- 前端：React 19 + Vite 6 + TypeScript（纯 CSS 深色看板 + 条形图）
- 后端：Express 4 + `node:sqlite`（Node 22.23.5）+ TypeScript / tsx
- 数据：`server/src/seed-data.ts` 是从真实裁决报告提取的结构化种子，非编造 demo 数据

## 数据源

`/workspace/codelens-*-verdict.md`（27 份裁决报告，含 A-15）、`codelens-decisions-log.md`（D-01~D-41）、`repo-push` git log（`3a4f338 → a109364`）。

## A-15 备注

A-15 预算守卫自治（BGA）候选写真 46/46 全绿，落 `server/candidates/a15-budget-guard.candidate.ts`，未 promote / 未接入 src（需单独授权）。本轮 A/B 双开因 NVIDIA NIM key 上游 401 无法真实派单，按 D-08 纪律由督导兜底写真裁决并如实记录，待 key 恢复后重派复核。
