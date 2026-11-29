/**
 * L2 可操作 API router —— 把工作台从「展示型」升级为「可操作型」。
 * 端点：
 *   GET  /api/ops/agent-runs          派单执行记录
 *   GET  /api/ops/pipeline-events     流水线事件
 *   GET  /api/ops/candidates          候选模块三态
 *   GET  /api/ops/health              编排健康度
 *   POST /api/ops/parse-verdict       解析裁决 markdown（body: {markdown} 或 {file}）
 *   POST /api/ops/import-verdict      解析 + 入库为轮次/findings（body: {file}）
 *   POST /api/ops/build-taskbook      生成零工具派单任务书（body: {round,topic,targetModule,sourceCode,role}）
 *   POST /api/ops/dispatch-preview    生成派单命令预览（脱敏，不执行）
 *   POST /api/ops/candidates/:id/status  更新候选状态（candidate→promoted→landed）
 * 安全：不执行进程、不接受 key、文件路径白名单（仅 /workspace 下的 codelens-*.md）。
 */
import { Router } from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { openDb, seed } from './seed.js';
import { parseVerdict, buildTaskBook, isSafeTaskFile } from './ops-core.js';

const db = openDb();
export const opsRouter = Router();

function rows(sql: string, ...args: SQLInputValue[]): Record<string, unknown>[] {
  return db.prepare(sql).all(...args) as Record<string, unknown>[];
}
function one(sql: string, ...args: SQLInputValue[]): Record<string, unknown> | undefined {
  return db.prepare(sql).get(...args) as Record<string, unknown> | undefined;
}

const WORKSPACE = '/workspace';
const VERDICT_RE = /^codelens-[\w-]+-verdict\.md$/;

function resolveVerdictPath(file: string): string | null {
  if (!VERDICT_RE.test(file)) return null;
  const full = resolve(WORKSPACE, file);
  if (!full.startsWith(WORKSPACE + '/')) return null;
  if (!existsSync(full)) return null;
  return full;
}

// ── 只读查询 ──────────────────────────────────────────────────────────────
opsRouter.get('/agent-runs', (_req, res) => {
  res.json(rows('SELECT * FROM agent_runs ORDER BY created_at, rowid'));
});
opsRouter.get('/pipeline-events', (req, res) => {
  const round = typeof req.query.round === 'string' ? req.query.round : null;
  res.json(round
    ? rows('SELECT * FROM pipeline_events WHERE round_id = ? ORDER BY rowid', round)
    : rows('SELECT * FROM pipeline_events ORDER BY rowid'));
});
opsRouter.get('/candidates', (_req, res) => {
  res.json(rows('SELECT * FROM candidate_modules ORDER BY round_id, id'));
});
opsRouter.get('/health', (_req, res) => {
  const taskCount = (one('SELECT COUNT(*) n FROM agent_runs') as { n: number }).n;
  const eventCount = (one('SELECT COUNT(*) n FROM pipeline_events') as { n: number }).n;
  const candCount = (one('SELECT COUNT(*) n FROM candidate_modules') as { n: number }).n;
  res.json({ ok: true, tables: { agent_runs: taskCount, pipeline_events: eventCount, candidate_modules: candCount } });
});

// ── 解析 + 入库 ───────────────────────────────────────────────────────────
opsRouter.post('/parse-verdict', (req, res) => {
  let markdown: string;
  if (typeof req.body?.markdown === 'string') {
    markdown = req.body.markdown;
  } else if (typeof req.body?.file === 'string') {
    const full = resolveVerdictPath(req.body.file);
    if (!full) { res.status(400).json({ error: 'invalid or missing verdict file' }); return; }
    markdown = readFileSync(full, 'utf8');
  } else {
    res.status(400).json({ error: 'provide markdown or file' }); return;
  }
  res.json(parseVerdict(markdown));
});

opsRouter.post('/import-verdict', (req, res) => {
  const file = req.body?.file;
  if (typeof file !== 'string') { res.status(400).json({ error: 'provide file' }); return; }
  const full = resolveVerdictPath(file);
  if (!full) { res.status(400).json({ error: 'invalid or missing verdict file' }); return; }
  const parsed = parseVerdict(readFileSync(full, 'utf8'));
  const roundId = file.replace(/^codelens-/, '').replace(/-verdict\.md$/, '').toUpperCase();
  // 入库：新轮次 + findings + 流水线事件（幂等：先删同 id 再插）
  const insert = db.prepare('INSERT OR REPLACE INTO rounds (id,title,phase,date,layer,summary,real_bugs,promoted,commit_hash,status,source_file,candidates) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const realBugs = parsed.counts['真 bug'] ?? 0;
  insert.run(roundId, parsed.title, '对抗裁决', new Date().toISOString().slice(0, 10), 'L2 编排能力层',
    `从 ${file} 自动解析入库`, realBugs, 0, parsed.commitHashes[0] ?? null, 'landed', file, null);
  const delF = db.prepare('DELETE FROM findings WHERE round_id = ?');
  const insF = db.prepare('INSERT INTO findings (id,round_id,side,severity,summary,verdict,detail) VALUES (?,?,?,?,?,?,?)');
  delF.run(roundId);
  for (const f of parsed.findings) insF.run(`${roundId}-${f.id}`, roundId, f.side, f.severity, f.summary, f.kind, f.verdict);
  res.json({ ok: true, roundId, imported: parsed.findings.length, counts: parsed.counts });
});

opsRouter.post('/build-taskbook', (req, res) => {
  const { round, topic, targetModule, sourceCode, role } = req.body ?? {};
  if (!round || !topic || !targetModule || typeof sourceCode !== 'string' || !['A', 'B'].includes(role)) {
    res.status(400).json({ error: 'need round/topic/targetModule/sourceCode/role(A|B)' }); return;
  }
  const taskBook = buildTaskBook({ round, topic, targetModule, sourceCode, role, constraints: req.body.constraints });
  res.json({ ok: true, taskBook, chars: taskBook.length });
});

// 派单命令预览：只生成命令字符串（key 用占位符），绝不执行、绝不接受 key
opsRouter.post('/dispatch-preview', (req, res) => {
  const { port, side, model, taskFile } = req.body ?? {};
  const p = Number(port);
  if (![8080, 8081].includes(p) || !['A', 'B'].includes(side) || typeof taskFile !== 'string') {
    res.status(400).json({ error: 'need port(8080|8081)/side(A|B)/taskFile' }); return;
  }
  if (!isSafeTaskFile(taskFile, [WORKSPACE])) { res.status(400).json({ error: 'unsafe taskFile path' }); return; }
  const safeModel = typeof model === 'string' && /^[\w./-]+$/.test(model) ? model : 'nvidia/nemotron-3-ultra-550b-a55b';
  const cmd = `KEYFILE=<受保护密钥文件> node dispatch3.mjs ${p} - ${safeModel} ${taskFile} <日志文件> - 8000`;
  res.json({ ok: true, command: cmd, note: '仅预览：真实派单由督导在受控环境执行，key 不经过 API。' });
});

// 候选状态流转：candidate → promoted → landed（单向，禁止回退）
opsRouter.post('/candidates/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body ?? {};
  const rank = ['candidate', 'promoted', 'landed'];
  const cur = one('SELECT status FROM candidate_modules WHERE id = ?', id) as { status: string } | undefined;
  if (!cur) { res.status(404).json({ error: 'candidate not found' }); return; }
  if (!rank.includes(status)) { res.status(400).json({ error: 'invalid status' }); return; }
  if (rank.indexOf(status) < rank.indexOf(cur.status)) {
    res.status(409).json({ error: `不允许回退: ${cur.status} → ${status}` }); return;
  }
  db.prepare('UPDATE candidate_modules SET status = ? WHERE id = ?').run(status, id);
  res.json({ ok: true, id, status });
});

// 开发用：重新 seed（不对外暴露危险操作）
opsRouter.post('/reseed', (_req, res) => { seed(db); res.json({ ok: true }); });
