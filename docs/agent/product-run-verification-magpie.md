# 测试运行产品验证文档：magpie 模型端到端

> 验证日期：2026-12-01
> 验证对象：用 magpie 模型（group/group-2 @ http://127.0.0.1:3425/v1）测试运行进化产品

## 已完成事项

### 1. 模型端点可达性验证

- endpoint: `http://127.0.0.1:3425/v1`
- 模型: `group/group-2`（magpie routing group）
- 验证：
  - `GET /v1/models` → HTTP 200，返回 `group/group-2` 模型 ✓
  - `POST /v1/chat/completions`（model=group/group-2, max_tokens=1）→ HTTP 200，返回真实 chat 完成响应（content="Usage", reasoning_content 完整推理过程）✓
  - `GET /` → HTTP 200，magpie 服务版本 0.1.4994，pid 3320 ✓

### 2. Agent 运行验证（用 magpie 模型真实运行）

- Codelens server 启动（node dist/app.js，8080）
- 创建会话：provider=custom, model=group/group-2 → session id `71355a0d-be19-4a98-b8db-558e515d75a0` ✓
- 发起 agent 运行：POST /api/v1/agent/stream
  - 请求体：provider=custom, model=group/group-2, customBaseUrl=http://127.0.0.1:3425/v1, apiKey=magpie-local, message="请用一句话介绍你自己，然后结束。"
  - 响应：HTTP 200，SSE 流完整 ✓
- SSE 流结果：
  - `connecting` → `upstream_first_byte`（2776ms）→ `reasoning` → `delta` → `done` ✓
  - 模型真实生成：reasoning="用户要求我用一句话介绍自己..."，delta="我是 CodeLens Agent，一个通过调用工具来完成用户任务的智能助手。" ✓
  - `done`: finishReason=stop, iteration=1, toolCallCount=0, promptTokens=7743, completionTokens=42 ✓
  - runId: `771f664d-1e77-481c-8e67-7630745433cb` ✓

### 3. 产品面板读数验证

- `GET /api/v1/rsi/product/coverage` → `{"act":21,"judge":26,"memory":5,"update":4,"total":56}` ✓
  - `update: 4` —— 反映 D4 题集补全（原 1 题 + 新增 3 题 = 4 题）✓
  - `total: 56` —— tasks.json 总题数 56（原 53 + 3 新题）✓
- `GET /api/v1/rsi/product/update-chain?session=71355a0d-...` → `{"judgeRunId":36,...,"detail":"判决 r36 后无 Update 注入记录"}` ✓
  - 链路证据返回真实数据（这次运行无 fail 判据，不产生 Update 注入，符合 Update 维语义）✓
- `GET /api/v1/runs?sessionId=71355a0d-...` → runId `771f664d-...`, status=ok ✓
  - magpie 运行的记录已落库 ✓

### 4. 验证过程中发现并解决的问题

| # | 问题 | 根因 | 修复 |
|---|------|------|------|
| 1 | chat/completions 400: invalid character 'm' | PowerShell curl -d 变量转义问题 | 改用 --data-binary @file 方式传 body |
| 2 | agent 运行 MISSING_API_KEY | Codelens 要求 apiKey 非空（req.apiKey || serverApiKey），magpie 不需要 key 但 Codelens 校验要求 | 请求体加 apiKey="magpie-local" 占位值 |
| 3 | 创建会话 400: 请求体不是合法的 JSON | PowerShell curl -d $body 变量展开问题 | 改用 --data-binary @file 方式传 body |

## 未完成事项

### 1. 结晶化（skill 阶段 6）
- 状态：搁置
- 原因：用户未提及

## 数据口径

- 模型端点：2026-12-01 curl 实测
- agent 运行：2026-12-01 10:12-10:13 实测，SSE 流完整捕获
- 产品面板读数：2026-12-01 10:13 curl 实测
- tasks.json：2026-12-01 node 解析统计（update:4, total:56）
---

## 追加：真实 api_key 验证（用户提供的 Python 代码等价验证）

### 5. 用户提供的 api_key 验证

- 用户提供 Python 代码（OpenAI SDK 调用 magpie）：
  - base_url: `http://127.0.0.1:3425/v1`
  - api_key: `sk-magpie-key-cccffa45db928a2183ee5dcdd1ff349abea5c5994b5e0fbc`
  - model: `group/group-2`
  - messages: `[{"role":"user","content":"hi"}]`
- 环境无 python，用 node fetch 等价验证（同样的 HTTP 请求 + 真实 api_key）
- 结果：`POST /v1/chat/completions` → `content: Hello!` ✓
- 结论：用户提供的 api_key 有效，magpie 模型 group/group-2 正常响应

### 6. 用真实 api_key 重新完成端到端 agent 运行

- Codelens server 启动（8080）
- 创建会话：provider=custom, model=group/group-2 → session `ac9fae18-aaf3-4aff-a174-6649438dea59` ✓
- 发起 agent 运行：POST /api/v1/agent/stream
  - 请求体含真实 api_key `sk-magpie-key-...`
  - 响应：HTTP 200，SSE 流 `delta` → `done`，无 error ✓
  - runId: `385cdf20-a7b3-45dc-8d9d-b472b20a5948`，elapsedMs 2304ms ✓
- 产品面板读数验证：
  - `GET /api/v1/rsi/product/coverage` → `{"act":21,"judge":26,"memory":5,"update":4,"total":56}` ✓
  - `GET /api/v1/rsi/product/update-chain?session=ac9fae18-...` → `{"judgeRunId":37,...,"detail":"判决 r37 后无 Update 注入记录"}` ✓（judge run 37，较上次 36 递增）
  - `GET /api/v1/runs?sessionId=ac9fae18-...` → runId `385cdf20-...`, status=ok ✓

### 7. 验证过程中发现并解决的问题（追加）

| # | 问题 | 根因 | 修复 |
|---|------|------|------|
| 4 | python 不在 PATH | 环境无 python 命令 | 用 node fetch 等价验证（同一 HTTP 请求 + 真实 api_key） |

### 8. 未完成事项（追加）

- 结晶化（skill 阶段 6）：搁置，用户未提及