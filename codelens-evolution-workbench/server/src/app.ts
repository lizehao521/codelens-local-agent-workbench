/** CodeLens 推演框架工作台 — 后端 API（Express + node:sqlite）。 */
import express from 'express';
import cors from 'cors';
import type { SQLInputValue } from 'node:sqlite';
import { openDb, createSchema, seed } from './seed.js';
import { META } from './seed-data.js';
import { opsRouter } from './ops-router.js';

const PORT = Number(process.env.PORT ?? 5174);
const db = openDb();
createSchema(db);
// 首次启动或空库时自动 seed
const count = (db.prepare('SELECT COUNT(*) AS n FROM rounds').get() as { n: number }).n;
if (count === 0) seed(db);

const app = express();
app.use(cors());
app.use(express.json());

function rows(sql: string, ...args: SQLInputValue[]): Record<string, unknown>[] {
  return db.prepare(sql).all(...args) as Record<string, unknown>[];
}
function one(sql: string, ...args: SQLInputValue[]): Record<string, unknown> | undefined {
  return db.prepare(sql).get(...args) as Record<string, unknown> | undefined;
}

// 概览
app.get('/api/overview', (_req, res) => {
  res.json({
    meta: META,
    totals: META.totals,
    phaseDistribution: rows('SELECT phase, COUNT(*) AS count FROM rounds GROUP BY phase'),
    verdictDistribution: rows('SELECT verdict, COUNT(*) AS count FROM findings GROUP BY verdict'),
    sideDistribution: rows('SELECT side, COUNT(*) AS count FROM findings GROUP BY side'),
    recentRounds: rows('SELECT * FROM rounds ORDER BY rowid DESC LIMIT 6'),
  });
});

// 轮次列表 + 详情
app.get('/api/rounds', (_req, res) => {
  res.json(rows('SELECT * FROM rounds ORDER BY rowid'));
});
app.get('/api/rounds/:id', (req, res) => {
  const round = one('SELECT * FROM rounds WHERE id = ?', req.params.id);
  if (!round) { res.status(404).json({ error: 'round not found' }); return; }
  res.json({
    round,
    findings: rows('SELECT * FROM findings WHERE round_id = ?', req.params.id),
    probes: rows('SELECT * FROM probes WHERE round_id = ?', req.params.id),
    duels: rows('SELECT * FROM duels WHERE round_id = ?', req.params.id),
    probeCases: rows('SELECT * FROM probe_cases WHERE round_id = ?', req.params.id),
  });
});

// 对抗矩阵
app.get('/api/duels', (_req, res) => {
  res.json(rows('SELECT * FROM duels ORDER BY rowid'));
});

// 写真探针用例
app.get('/api/probe-cases', (_req, res) => {
  res.json(rows('SELECT * FROM probe_cases'));
});

// 编排阶段
app.get('/api/stages', (_req, res) => {
  res.json(rows('SELECT * FROM stages ORDER BY order_index'));
});

// 决策日志
app.get('/api/decisions', (_req, res) => {
  res.json(rows('SELECT * FROM decisions'));
});

// 重新 seed（开发用）
app.post('/api/reseed', (_req, res) => {
  seed(db);
  res.json({ ok: true });
});

// L2 可操作 API（派单/探针/裁决解析/候选流转）
app.use('/api/ops', opsRouter);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`CodeLens Evolution Workbench API listening on http://0.0.0.0:${PORT}`);
});
