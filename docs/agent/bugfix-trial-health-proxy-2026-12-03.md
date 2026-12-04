# BUG 记录：试用健康探针不读代理导致「上游不可达」假红

- 记录日期：2026-12-03
- 状态：已修复（最小改动），server `typecheck` / `build` 通过
- 严重级别：中（不阻断真实对话，但会让用户误判上游不可用）
- 发现场景：在需要 HTTPS 出网代理的沙箱环境中配置 NVIDIA 上游后，`/api/v1/agent/trial-status` 报 `unreachable`，而实际 Agent 对话请求成功

## 1. 现象

- 服务端已配置兜底 Key 与试用上游（`TRIAL_MODE_ENABLED=true`、`TRIAL_PROVIDER=nvidia`）。
- 通过 `POST /api/v1/agent/stream` 发起真实对话：上游返回正常，SSE `delta` 有内容、`done` 为 `stop`。
- 同时 `GET /api/v1/agent/trial-status` 返回：

```json
{
  "trialUpstream": {
    "provider": "nvidia",
    "model": "thinkingmachines/inkling-2-small",
    "health": {
      "status": "unreachable",
      "detail": "上游（integrate.api.nvidia.com）不可达（网络错误）",
      "durationMs": 10539
    }
  }
}
```

- 设置页据 `health.status !== 'ok'` 展示红色错误「试用上游不可达或暂不可用」，与真实可用状态矛盾。
- 启动日志同时出现：`[codelens] 试用上游真实生成探测未通过（unreachable）`。

## 2. 根因

- 试用健康探针 `TrialHealthService.checkOnce()` 使用 `globalThis.fetch` 发 `POST /chat/completions`。
- Node 内置 `fetch`（undici）**不会自动读取** `HTTP_PROXY` / `HTTPS_PROXY` 环境变量。本环境外网必须经 `http://127.0.0.1:18080` 代理，因此直连在约 10.5s 后以连接超时失败。
- 真正的对话链路走 `OpenAICompatibleAdapter`，它已经显式检测代理变量并构造 `EnvHttpProxyAgent`，所以对话可用。
- 附带因素：adapter 引入 npm 包 `undici` 时，其 `index.js` 会重写 `globalThis.fetch`，因此即便用 `node --use-env-proxy` 启动，探针仍可能落到 npm undici 的默认 Agent 上，行为不一致。
- 结论：同一进程内存在两条出网路径（探针 vs 适配器），代理语义不一致 → 假红。

## 3. 修复位置

文件：`server/src/services/agent/trial-health.service.ts`

- 新增代理变量检测与 `EnvHttpProxyAgent`（第 13–35 行）。
- 探针的默认 fetch 改为：存在代理变量时统一走 `undiciFetch(..., { dispatcher: PROXY_AGENT })`，否则保持 `globalThis.fetch`。
- 调用点由 `this.cfg.fetchFn ?? globalThis.fetch` 改为 `this.cfg.fetchFn ?? DEFAULT_FETCH`（约第 142 行）。

修复后 `GET /api/v1/agent/trial-status`：

```json
"health": {
  "status": "ok",
  "detail": null,
  "durationMs": 657,
  "tokens": { "promptTokens": 16, "completionTokens": 1 }
}
```

## 4. 影响范围

- 受影响功能：设置页 / 顶部试用状态展示、`GET /api/v1/agent/trial-status`、启动期试用上游自检。
- 不受影响：真实对话与 Agent 任务（adapter 一直走代理）；无代理环境的直连部署（`PROXY_ENV` 为空时行为与修复前一致）。
- 数据与安全：探针仍只发送固定 `ping` 与 `max_tokens=1`；不涉及密钥落库或日志输出，修复不改变安全边界。
- 回归风险：低。仅在存在代理变量时切换 fetch 实现；`fetchFn` 注入（测试用）优先级不变。

## 5. 验证方式

1. `cd server && npm run typecheck && npm run build` 通过。
2. 重启服务，`GET /api/v1/agent/trial-status` 的 `health.status` 为 `ok`，`durationMs` 约 0.6s。
3. `POST /api/v1/agent/stream` 真实请求成功（`finishReason: stop`，返回预期文本）。
4. 设置页不再展示红色「试用上游不可达」。

## 6. 后续建议

- 若后续还有其它直连上游的旁路逻辑（如模型同步），应统一复用同一套「代理感知 fetch」，避免再次出现两条出网路径。
- 可补充单测：设置 `HTTPS_PROXY` 且注入 fetch 时，断言探针选择代理分支（或至少断言 `fetchFn` 注入仍优先）。
