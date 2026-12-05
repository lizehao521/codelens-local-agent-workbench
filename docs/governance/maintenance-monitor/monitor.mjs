#!/usr/bin/env node
/**
 * 维护监控巡检（maintenance-monitor）
 *
 * 只读巡检，不修改产品代码。串行执行所有检查项，输出结构化快照，
 * 并与基线对比判定 HEALTHY / DRIFT / DOWN。
 *
 * 用法：
 *   node monitor.mjs                          # 巡检并打印摘要（不落盘）
 *   node monitor.mjs --baseline=baseline.json # 与基线对比
 *   node monitor.mjs --out=snapshot.json      # 落盘快照
 *
 * 退出码：0 = HEALTHY；1 = DRIFT（有检查项退化）；2 = DOWN（服务不可达 / 脚本自身异常）
 *
 * 设计约束：
 *  - 完全只读：除 --out 指定的快照文件外，不写产品仓库任何文件。
 *  - 单项隔离：每个检查项独立 try/catch + 超时，任一失败不影响其余项。
 *  - 可证伪：传入人为篡改的基线必须能报出 DRIFT（见 evidence/falsify.log）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = resolve(HERE, '../../codelens-local-agent-workbench');
const SERVER = join(PROJECT, 'server');
const HEALTH_URL = process.env.MONITOR_HEALTH_URL ?? 'http://localhost:8080/api/health';

function arg(name) {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
}

/** 串行跑一条外部命令，返回 {exitCode, stdout, stderr, ms, timedOut}。 */
function run(cmd, args, cwd, timeoutMs, maxBuffer = 12 * 1024 * 1024) {
  const t = Date.now();
  const r = spawnSync(cmd, args, {
    cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  return {
    exitCode: r.status ?? -1,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    ms: Date.now() - t,
    timedOut: r.error?.code === 'ETIMEDOUT' || r.error?.kind === 'ETIMEDOUT',
    error: r.error?.message,
  };
}

function check(name, r, ok, detail, unexec = false) {
  // unexec = 检查无法执行/报告不可得（exit 2 约定），按脚本设计「绝不当成通过」，
  // 但它不是代码漂移——单列为 UNEXEC 状态，不计入 DRIFT 判定，仅在摘要中告警补前置。
  return { name, ok, unexec, detail, ms: r.ms, exitCode: r.exitCode, timedOut: !!r.timedOut, error: r.error };
}

/** 从 vitest dot reporter 输出解析 Test Files / Tests 数。 */
function parseVitest(out) {
  const f = out.match(/Test Files\s+(\d+)\s+passed\s*\((\d+)\)/);
  const t = out.match(/Tests\s+(\d+)\s+passed\s*\((\d+)\)/);
  const fail = /(\d+)\s+failed/.exec(out);
  return {
    filesPassed: f ? Number(f[1]) : null,
    filesTotal: f ? Number(f[2]) : null,
    testsPassed: t ? Number(t[1]) : null,
    testsTotal: t ? Number(t[2]) : null,
    failed: fail ? Number(fail[1]) : 0,
  };
}

const checks = [];

// 1) CI 判据通道：核心质量门
{
  const r = run('npx', ['vitest', 'run', '--config', 'vitest.ci-guards.config.ts', '--reporter=dot'], SERVER, 300_000);
  const v = parseVitest(r.stdout + r.stderr);
  const ok = r.exitCode === 0 && v.failed === 0 && v.filesPassed !== null && v.filesTotal === v.filesPassed;
  checks.push(check('ci-guards', r, ok, { ...v, note: r.exitCode === 0 ? 'CI 判据通道全绿' : 'CI 判据通道异常' }));
}

// 2) server tsc
{
  const r = run('./node_modules/.bin/tsc', ['-p', 'tsconfig.json', '--noEmit'], SERVER, 180_000);
  const errs = (r.stdout.match(/error TS/g) ?? []).length;
  checks.push(check('server-tsc', r, r.exitCode === 0 && errs === 0, { errors: errs, note: r.exitCode === 0 ? '类型检查通过' : '存在类型错误' }));
}

// 3) 架构漂移哨兵
{
  const r = run('node', ['scripts/check-arch-drift.mjs'], PROJECT, 60_000);
  checks.push(check('arch-drift', r, r.exitCode === 0, { note: r.exitCode === 0 ? '架构文档无漂移' : '架构文档漂移或被篡改' }));
}

// 4) 文件行数棘轮
{
  const r = run('node', ['scripts/check-file-size.mjs'], PROJECT, 120_000);
  checks.push(check('file-size-ratchet', r, r.exitCode === 0, { note: r.exitCode === 0 ? '文件行数达标' : '有文件越线或清单孤儿' }));
}

// 5) 覆盖率地板（exit 2 = UNEXEC 报告不可得：告警补前置，但不当成代码漂移）
{
  const r = run('node', ['scripts/check-coverage-floor.mjs', '--package=server'], PROJECT, 180_000);
  const unexec = r.exitCode === 2;
  const ok = r.exitCode === 0;
  const note = unexec ? 'UNEXEC：覆盖率报告不存在，需先跑 npm run test:coverage 生成' : (ok ? '覆盖率达标' : '覆盖率低于地板');
  const c = check('coverage-floor', r, ok, { note, hint: unexec ? 'cd server && npm run test:coverage' : undefined }, unexec);
  checks.push(c);
}

// 6) 候选 include 完整性：CI 配置里 include 的候选文件必须都存在（防孤儿 include）
{
  try {
    const cfg = readFileSync(join(SERVER, 'vitest.ci-guards.config.ts'), 'utf8');
    const includes = [...cfg.matchAll(/candidates\/[a-z0-9.-]+\.candidate\.ts/g)].map((m) => m[0]);
    const missing = includes.filter((rel) => !existsSync(join(SERVER, rel)));
    const candidateTotal = readdirSync(join(SERVER, 'candidates')).filter((f) => f.endsWith('.candidate.ts')).length;
    checks.push({
      name: 'candidate-include-integrity', ok: missing.length === 0,
      detail: { ciIncludes: includes.length, candidateTotal, missing }, ms: 0, exitCode: 0, timedOut: false,
    });
  } catch (e) {
    checks.push({ name: 'candidate-include-integrity', ok: false, detail: { error: e.message }, ms: 0, exitCode: -1, timedOut: false });
  }
}

// 7) 服务健康（含版本 / DB）
{
  let ok = false; let detail = {};
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(8000) });
    const j = await res.json();
    detail = { status: j.status, version: j.version, db: j.db?.ok, tables: j.db?.tables, uptimeSec: Math.round(j.uptime ?? 0) };
    ok = res.ok && j.status === 'ok' && j.db?.ok === true;
  } catch (e) {
    detail = { error: e.message };
  }
  checks.push({ name: 'service-health', ok, detail, ms: 0, exitCode: 0, timedOut: false });
}

// 8) git 工作区漂移（信息项，不算健康失败——RSI/π 产物本就未提交）
{
  const r = run('git', ['status', '--porcelain'], PROJECT, 30_000);
  const changed = r.stdout.split('\n').filter(Boolean).length;
  const head = run('git', ['rev-parse', '--short', 'HEAD'], PROJECT, 30_000);
  checks.push({
    name: 'git-state', ok: true,
    detail: { head: head.stdout.trim(), uncommitted: changed, note: '信息项：未提交变更为 RSI/π 治理产物，不计入健康判定' },
    ms: r.ms, exitCode: r.exitCode, timedOut: false,
  });
}

// ---- 汇总 ----
const unexec = checks.filter((c) => c.unexec);
const failed = checks.filter((c) => !c.ok && !c.unexec); // UNEXEC 不计入 DRIFT
const serviceDown = !checks.find((c) => c.name === 'service-health')?.ok;
const overall = serviceDown ? 'DOWN' : failed.length ? 'DRIFT' : 'HEALTHY';

const ci = checks.find((c) => c.name === 'ci-guards')?.detail ?? {};
const snap = {
  schema: 'maintenance-monitor/v1',
  captured_at: new Date().toISOString(),
  project: PROJECT,
  overall,
  summary: {
    checks_total: checks.length,
    checks_passed: checks.filter((c) => c.ok).length,
    failed_names: failed.map((c) => c.name),
    unexec_names: unexec.map((c) => c.name),
    ci_files: ci.filesPassed != null ? `${ci.filesPassed}/${ci.filesTotal}` : null,
    ci_tests: ci.testsPassed != null ? `${ci.testsPassed}/${ci.testsTotal}` : null,
    version: checks.find((c) => c.name === 'service-health')?.detail?.version ?? null,
    git_head: checks.find((c) => c.name === 'git-state')?.detail?.head ?? null,
  },
  checks,
};

// ---- 基线对比 ----
const baselinePath = arg('baseline');
if (baselinePath && existsSync(baselinePath)) {
  const base = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const deltas = [];
  const bci = base.summary ?? {};
  if (bci.ci_files && snap.summary.ci_files && bci.ci_files !== snap.summary.ci_files) {
    deltas.push({ field: 'ci_files', from: bci.ci_files, to: snap.summary.ci_files });
  }
  if (bci.ci_tests && snap.summary.ci_tests && bci.ci_tests !== snap.summary.ci_tests) {
    deltas.push({ field: 'ci_tests', from: bci.ci_tests, to: snap.summary.ci_tests });
  }
  if (bci.version && snap.summary.version && bci.version !== snap.summary.version) {
    deltas.push({ field: 'version', from: bci.version, to: snap.summary.version });
  }
  snap.baseline_compare = { baseline_path: baselinePath, deltas, drifted: deltas.length > 0 };
}

const out = arg('out');
if (out) {
  writeFileSync(out, JSON.stringify(snap, null, 2), 'utf8');
}

// ---- 人类可读摘要 ----
console.log(`[maintenance-monitor] ${snap.captured_at}  overall=${overall}`);
for (const c of checks) {
  const mark = c.ok ? 'OK  ' : c.unexec ? 'UNEX' : 'FAIL';
  console.log(`  ${mark} ${c.name.padEnd(28)} ${c.ms ? c.ms + 'ms' : ''}`);
}
if (unexec.length) console.log('  UNEXEC 前置未就绪：' + unexec.map((c) => `${c.name}(${c.detail?.hint ?? '补前置'})`).join(', '));
console.log(`  CI: ${snap.summary.ci_files ?? '-'} files / ${snap.summary.ci_tests ?? '-'} tests  version=${snap.summary.version ?? '-'}`);
if (snap.baseline_compare?.deltas.length) {
  console.log('  DELTA:', JSON.stringify(snap.baseline_compare.deltas));
}

// 退出码纳入基线漂移：相对基线的 CI/版本变化同样视为需要关注（退出 1），
// 否则定时巡检在「绝对健康但相对漂移」时会误报绿灯。
const baselineDrifted = snap.baseline_compare?.drifted === true;
if (baselineDrifted && overall === 'HEALTHY') {
  console.log('  BASELINE_DRIFT: 绝对健康但相对基线已漂移（退出码 1，需关注）');
}
process.exit(overall === 'DOWN' ? 2 : (overall === 'DRIFT' || baselineDrifted) ? 1 : 0);
