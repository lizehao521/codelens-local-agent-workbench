#!/usr/bin/env node
/**
 * RSI/π 批量演练驱动器（一次性测试脚本，位于 scratch/，不进产品源码）。
 *
 * 每轮：
 *   1) 干活轮 rsiMeasure=false，执行 tasks.json 中的任务；
 *   2) 清空消息/工具历史，固定探针 rsiMeasure=true 进 Judge + 跨代对账；
 *   3) 直接只读 SQLite 采集 judge_runs / policy_injections / policy_rsi_runs；
 *   4) 校验任务产物（不采信 Agent 自述），SSE 落盘。
 *
 * 用法：node scratch/rsi-batch/run-batch.mjs [--only=id] [--limit=N] [--no-probe] [--session=uuid]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = resolve(HERE, '..', '..');
const ROOT = resolve(SERVER, '..');
const ENV = join(SERVER, '.env');
if (existsSync(ENV)) process.loadEnvFile(ENV);

const BASE = process.env.RSI_SERVER_URL ?? 'http://127.0.0.1:8080';
const DB_PATH = process.env.AGENT_DB_PATH ? resolve(process.env.AGENT_DB_PATH) : join(SERVER, 'data', 'codelens.db');
const MODEL = process.env.RSI_MODEL ?? 'thinkingmachines/inkling-2-small';
const BASE_URL = process.env.RSI_BASE_URL ?? 'https://integrate.api.nvidia.com/v1';
const API_KEY = process.env.RSI_API_KEY ?? process.env.LLM_SERVER_API_KEY ?? '';
const DATA = join(HERE, 'evidence');
mkdirSync(DATA, { recursive: true });

const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice(7);
const limitRaw = (args.find((a) => a.startsWith('--limit=')) ?? '').slice(8);
const limit = limitRaw ? Number(limitRaw) : Infinity;
const noProbe = args.includes('--no-probe');
const sessionArg = (args.find((a) => a.startsWith('--session=')) ?? '').slice(10);
const list = JSON.parse(readFileSync(join(HERE, 'tasks.json'), 'utf8'));
let tasks = list.tasks;
if (only) tasks = tasks.filter((t) => t.id === only);
if (Number.isFinite(limit)) tasks = tasks.slice(0, limit);
if (!API_KEY) throw new Error('缺少 RSI_API_KEY/LLM_SERVER_API_KEY');

function ts() { return new Date().toISOString(); }
function log(...a) { console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}]`, ...a); }

function parseSse(raw) {
  let event = '';
  const events = [];
  const texts = [];
  const errors = [];
  let sessionId = null;
  let done = null;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) {
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let j;
      try { j = JSON.parse(payload); } catch { continue; }
      const type = j.type || event;
      events.push(type);
      if (!sessionId) sessionId = j.sessionId ?? j.session_id ?? (type === 'run:start' ? j.session?.id : null) ?? null;
      if (type === 'delta' && typeof j.text === 'string') texts.push(j.text);
      if (type === 'done') done = j;
      if (type === 'error' || type === 'run_error' || type === 'upstream_error') errors.push(j);
    }
  }
  return { sessionId, events, reply: texts.join(''), errors, done };
}

async function post(message, rsiMeasure, sessionId) {
  const body = {
    provider: 'custom', model: MODEL, customBaseUrl: BASE_URL, apiKey: API_KEY,
    message, channelMode: 'native', rsiMeasure, rsiMeasureSamples: 1,
    temperature: 0.2, maxTokens: 32768, maxIterations: 20,
    ...(sessionId ? { sessionId } : {}),
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10 * 60_000);
  try {
    const res = await fetch(`${BASE}/api/v1/agent/stream`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: ctrl.signal,
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 500)}`);
    return { raw, ...parseSse(raw) };
  } finally { clearTimeout(timer); }
}

function dbRows(sql, params = []) {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try { return db.prepare(sql).all(...params); } finally { db.close(); }
}
function clearHistory(sessionId) {
  const db = new DatabaseSync(DB_PATH);
  try {
    db.prepare('DELETE FROM tool_calls WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM messages WHERE session_id = ?').run(sessionId);
  } finally { db.close(); }
}
function latestEvidence(sessionId, sinceMs) {
  const judge = dbRows(
    `SELECT id, verdict, score, coverage, executed, total, created_at
       FROM judge_runs WHERE session_id = ? ORDER BY created_at DESC LIMIT 3`, [sessionId],
  );
  const injections = dbRows(
    `SELECT policy_version, lesson, created_at FROM policy_injections
      WHERE session_id = ? ORDER BY created_at DESC LIMIT 5`, [sessionId],
  );
  const generations = dbRows(
    `SELECT generation, prev_generation, verdict, exit_code, reasons_json, metrics_json, created_at
       FROM policy_rsi_runs WHERE session_id = ? ORDER BY created_at DESC LIMIT 3`, [sessionId],
  );
  const policies = dbRows(
    `SELECT version, parent_version, source_judgment, created_at FROM policy_versions ORDER BY version DESC LIMIT 5`,
  );
  return { judge, injections, generations, policies, sinceMs };
}

function verifyExpect(task) {
  const c = task.check;
  if (!c) return { ok: null, detail: 'no mechanical check' };
  // Agent 的沙箱根是 server/workspace；兼容误写到 server/scratch 的情况。
  const candidates = [join(SERVER, 'workspace', c.file), join(SERVER, c.file)];
  const file = candidates.find((p) => existsSync(p));
  if (!file) return { ok: false, detail: `产物不存在：${c.file}` };
  const text = readFileSync(file, 'utf8');
  if (c.minChars && text.length < c.minChars) return { ok: false, detail: `内容过短 ${text.length}<${c.minChars}` };
  if (c.includes) {
    const missing = c.includes.filter((x) => !text.includes(x));
    if (missing.length) return { ok: false, detail: `缺少关键内容：${missing.join(',')}` };
  }
  if (c.json) {
    try {
      const j = JSON.parse(text);
      if (!j.uuid || typeof j.result !== 'number') return { ok: false, detail: 'JSON 缺 result(number)/uuid' };
    } catch (e) { return { ok: false, detail: `JSON 非法：${e.message}` }; }
  }
  return { ok: true, detail: `产物校验通过（${text.length} 字符）`, file };
}

const summary = [];
let sessionId = sessionArg || null;
log(`模型=${MODEL} upstream=${BASE_URL} 任务=${tasks.length} 探针=${noProbe ? 'off' : 'on'}`);

for (let i = 0; i < tasks.length; i++) {
  const task = tasks[i];
  const started = Date.now();
  const startedAt = ts();
  log(`\n══ ${i + 1}/${tasks.length} ${task.id} [${task.dimension}] ${task.title} ══`);
  let work;
  try {
    work = await post(task.prompt, false, sessionId);
    if (!sessionId && work.sessionId) sessionId = work.sessionId;
    writeFileSync(join(DATA, `${task.id}.work.sse.txt`), work.raw);
    log(`干活轮 ${((Date.now() - started) / 1000).toFixed(1)}s session=${sessionId ?? '(none)'} reply=${work.reply.slice(0, 100).replace(/\s+/g, ' ')}`);
    if (work.errors.length) log('上游/运行错误：', JSON.stringify(work.errors).slice(0, 600));
  } catch (e) {
    log('干活轮异常：', e.message);
    summary.push({ id: task.id, dimension: task.dimension, workOk: false, error: e.message, startedAt });
    continue;
  }

  // 给 Judge/RSI 后台收尾留时间，再读库。
  await new Promise((r) => setTimeout(r, 1500));
  const artifact = verifyExpect(task);
  log(`产物：${artifact.ok === true ? 'PASS' : artifact.ok === false ? 'FAIL' : 'N/A'} — ${artifact.detail}`);

  let probe = null;
  if (!noProbe && sessionId) {
    // 固定探针必须从空上下文开始；π 仍由服务端按 session 注入。
    clearHistory(sessionId);
    const probeStarted = Date.now();
    try {
      probe = await post(list.fixedProbe.message, true, sessionId);
      writeFileSync(join(DATA, `${task.id}.probe.sse.txt`), probe.raw);
      log(`测量轮 ${((Date.now() - probeStarted) / 1000).toFixed(1)}s reply=${probe.reply.slice(0, 90).replace(/\s+/g, ' ')}`);
    } catch (e) {
      log('测量轮异常：', e.message);
      probe = { error: e.message };
    }
    await new Promise((r) => setTimeout(r, 6000));
  }

  const evidence = sessionId ? latestEvidence(sessionId, started) : null;
  const record = {
    id: task.id, dimension: task.dimension, title: task.title, startedAt,
    durationMs: Date.now() - started, sessionId,
    workOk: Boolean(work.done) && work.errors.length === 0,
    workDone: work.done ?? null, workErrors: work.errors,
    reply: work.reply.slice(0, 1000), artifact,
    probe: probe ? {
      ok: Boolean(probe.done) && !probe.errors?.length,
      reply: (probe.reply ?? '').slice(0, 2000), done: probe.done ?? null, error: probe.error,
    } : null,
    evidence,
  };
  summary.push(record);
  writeFileSync(join(DATA, 'batch-result.json'), JSON.stringify({ sessionId, model: MODEL, updatedAt: ts(), summary }, null, 2));
  writeFileSync(join(DATA, `${task.id}.evidence.json`), JSON.stringify(record, null, 2));

  const lastGen = evidence?.generations?.[0];
  const lastJudge = evidence?.judge?.[0];
  const lastInject = evidence?.injections?.[0];
  log(`Judge=${lastJudge ? `${lastJudge.verdict} score=${lastJudge.score} ${lastJudge.executed}/${lastJudge.total}` : 'UNEXEC'} ` +
      `RSI=${lastGen ? `${lastGen.verdict}/exit=${lastGen.exit_code} gen=${lastGen.generation}` : 'UNEXEC'} ` +
      `π=${lastInject ? `v${lastInject.policy_version} ${lastInject.lesson.slice(0, 60)}` : '无新经验'}`);
}

writeFileSync(join(DATA, 'batch-result.json'), JSON.stringify({ sessionId, model: MODEL, updatedAt: ts(), summary }, null, 2));
log(`\n完成：${summary.length} 项；结果 ${join(DATA, 'batch-result.json')}`);
log(`SESSION=${sessionId ?? ''}`);
