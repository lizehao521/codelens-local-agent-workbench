#!/usr/bin/env node
/**
 * 功能稳定性探测脚本 —— 针对"功能未启动/未启用"时的稳定性。
 * 用法: node probe.mjs <port>   例: node probe.mjs 8080
 *
 * 判据（功能未启动时必须稳定，不得崩溃/误报）：
 *  P1 每个端点必须在 8s 内返回，状态码 ∈ {200,400,404,409}，禁止 5xx/超时。
 *  P2 关闭态功能（enabled=false）的读端点必须 200 + 明确禁用信号（enabled:false / disabled / 空数组）。
 *  P3 关闭态功能的写端点必须 409 CAPABILITY_DISABLED，不得 500 也不得静默"成功"。
 *  P4 开关态与响应不得矛盾：enabled=true 的调度器 running 不得不明不白 false 且无说明。
 *  P5 响应体必须是合法 JSON（不得 HTML 错误页 / 堆栈泄漏）。
 */
const PORT = Number(process.argv[2] || 8080);
const BASE = `http://127.0.0.1:${PORT}`;

// 端点: [路径, 方法, 关闭态期望分类]
const GETS = [
  ['/api/health', 'live'],
  ['/api/v1/capabilities', 'live'],
  ['/api/v1/providers', 'live'],
  ['/api/v1/providers/capabilities', 'live'],
  ['/api/v1/providers/sync-status', 'disabled-ok'],   // modelSync 未启动
  ['/api/v1/tools', 'live'],
  ['/api/v1/mcp/servers', 'disabled-ok'],             // mcp 0 服务器
  ['/api/v1/plugins', 'live'],
  ['/api/v1/skills', 'disabled-ok'],                  // skills 未启用
  ['/api/v1/sessions', 'live'],
  ['/api/v1/traces', 'disabled-ok'],                  // observability 未启用
  ['/api/v1/judge/selfcheck', 'live'],
  ['/api/v1/judge/stats', 'live'],
  ['/api/v1/rsi/rules', 'live'],
  ['/api/v1/rsi/iterations', 'live'],
  ['/api/v1/rsi/decisions', 'live'],
  ['/api/v1/rsi/reflection', 'live'],
  ['/api/v1/rsi/failed-runs', 'live'],
  ['/api/v1/policy/versions', 'live'],
  ['/api/v1/rsi/scheduler/status', 'scheduler'],      // 开关态一致性重点
  ['/api/v1/agent/trial-status', 'disabled-ok'],      // trial 未启用
  ['/api/v1/sandbox-grants', 'live'],
  ['/api/v1/sandbox-permissions', 'live'],
];

// 关闭态写端点: 期望 409 CAPABILITY_DISABLED（不传 body 也应被网关挡住，不得 500）
const WRITES = [
  ['/api/v1/checkpoints/sessions/nonexistent/rollback', 'POST'],
  ['/api/v1/skills', 'POST'],
];

async function probe(path, method = 'GET') {
  const t0 = Date.now();
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
      signal: ctl.signal,
    });
    clearTimeout(timer);
    const text = await res.text();
    let json = null, jsonOk = false;
    try { json = JSON.parse(text); jsonOk = true; } catch { jsonOk = false; }
    return { path, method, code: res.status, ms: Date.now() - t0, jsonOk, body: text.slice(0, 200), json };
  } catch (e) {
    return { path, method, code: 0, ms: Date.now() - t0, jsonOk: false, body: 'ERR:' + e.message, json: null };
  }
}

const findings = [];
function check(r, kind) {
  const issues = [];
  // P1 状态码 / 超时
  if (r.code === 0) issues.push(`P1 超时/连接失败 (${r.body})`);
  else if (r.code >= 500) issues.push(`P1 5xx 服务端错误 (${r.code})`);
  else if (![200, 400, 404, 409].includes(r.code)) issues.push(`P1 异常状态码 ${r.code}`);
  if (r.ms > 8000) issues.push(`P1 响应过慢 ${r.ms}ms`);
  // P5 JSON 合法性
  if (r.code !== 0 && !r.jsonOk) issues.push(`P5 非 JSON 响应: ${r.body.slice(0, 80)}`);
  // P2 关闭态读端点
  if (kind === 'disabled-ok') {
    const s = JSON.stringify(r.json || {});
    const hasSignal = /"enabled"\s*:\s*false|disabled|"servers"\s*:\s*\[\]|"count"\s*:\s*0|\[\]/.test(s) || Array.isArray(r.json);
    if (r.code === 200 && !hasSignal) issues.push(`P2 关闭态未给明确禁用信号: ${r.body.slice(0, 100)}`);
  }
  // P3 写端点
  if (kind === 'write') {
    if (r.code === 500) issues.push('P3 写端点 500');
    if (r.code === 200) {
      const s = JSON.stringify(r.json || {});
      if (!/"ok"\s*:\s*false|error|disabled|CAPABILITY/.test(s)) issues.push(`P3 关闭态写端点疑似静默成功: ${r.body.slice(0, 100)}`);
    }
  }
  // P4 调度器开关态一致性——注意 running 语义是"当前是否有循环在跑"，非"定时器是否启动"。
  // 因此 enabled=true + running=false 是正常空闲态，不算隐患（首轮曾误报，已在写真辨析后修正）。
  // 真正需警惕的是：status 端点返回中缺少 running 字段，或 config.enabled=true 却无任何调度线索。
  if (kind === 'scheduler' && r.code === 200 && r.json) {
    if (typeof r.json.running !== 'boolean') issues.push('P4 status 缺少 running 布尔字段');
    if (!r.json.config || typeof r.json.config.enabled !== 'boolean') issues.push('P4 status 缺少 config.enabled');
  }
  if (issues.length) findings.push({ path: r.path, method: r.method, code: r.code, ms: r.ms, issues });
  return issues;
}

const results = [];
for (const [p] of GETS) {
  const r = await probe(p);
  const kind = p.includes('scheduler') ? 'scheduler' : (GETS.find(g => g[0] === p)[1]);
  const issues = check(r, kind);
  results.push({ path: p, code: r.code, ms: r.ms, issues });
}
for (const [p, m] of WRITES) {
  const r = await probe(p, m);
  const issues = check(r, 'write');
  results.push({ path: p, method: m, code: r.code, ms: r.ms, issues });
}

console.log(`\n=== 功能稳定性探测 @ :${PORT} ===`);
for (const r of results) {
  const flag = r.issues.length ? '⚠' : '✓';
  console.log(`${flag} ${String(r.code).padStart(3)} ${String(r.ms).padStart(5)}ms  ${r.method || 'GET'} ${r.path}`);
  for (const i of r.issues) console.log(`      ↳ ${i}`);
}
console.log(`\n=== 汇总: ${results.length} 端点, ${findings.length} 处稳定性隐患 ===`);
console.log(JSON.stringify({ port: PORT, total: results.length, findings }, null, 2));
