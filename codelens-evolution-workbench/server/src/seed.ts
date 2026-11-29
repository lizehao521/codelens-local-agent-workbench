/** 把种子数据写入 SQLite（node:sqlite），建表 + 幂等重置。 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUNDS, DUELS, PROBE_CASES, DECISIONS, PIPELINE_STAGES, META, type Finding } from './seed-data.js';

const __dir = dirname(fileURLToPath(import.meta.url));
export const DB_PATH = resolve(__dir, '../data/workbench.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export function openDb(): DatabaseSync {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode=WAL;');
  return db;
}

/** 幂等加列：老库升级不丢数据（全栈工程的数据迁移基础）。 */
function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some(c => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export function createSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rounds (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, phase TEXT, date TEXT, layer TEXT,
      summary TEXT, real_bugs INTEGER DEFAULT 0, promoted INTEGER DEFAULT 0,
      commit_hash TEXT, status TEXT
    );
    CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY, round_id TEXT NOT NULL, side TEXT, severity TEXT,
      summary TEXT, verdict TEXT, detail TEXT
    );
    CREATE TABLE IF NOT EXISTS probes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, round_id TEXT, name TEXT, pass INTEGER, total INTEGER, note TEXT
    );
    CREATE TABLE IF NOT EXISTS duels (
      id INTEGER PRIMARY KEY AUTOINCREMENT, from_side TEXT, to_side TEXT, round_id TEXT,
      finding_count INTEGER, true_count INTEGER, topic TEXT
    );
    CREATE TABLE IF NOT EXISTS probe_cases (
      id TEXT PRIMARY KEY, round_id TEXT, name TEXT, category TEXT, status TEXT, note TEXT
    );
    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY, round_id TEXT, problem TEXT, type TEXT, disposition TEXT, status TEXT
    );
    CREATE TABLE IF NOT EXISTS stages (
      key TEXT PRIMARY KEY, label TEXT, description TEXT, order_index INTEGER
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY, value TEXT
    );
    /* L1 新增：承载可操作流水线的执行记录与数据溯源 */
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY, round_id TEXT, side TEXT, phase TEXT, model TEXT,
      status TEXT, task_chars INTEGER DEFAULT 0, tool_calls INTEGER DEFAULT 0,
      completion_tokens INTEGER DEFAULT 0, log_path TEXT, note TEXT, created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS pipeline_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, round_id TEXT, stage TEXT,
      status TEXT, detail TEXT, created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS candidate_modules (
      id TEXT PRIMARY KEY, round_id TEXT, path TEXT, status TEXT,
      probes_pass INTEGER DEFAULT 0, probes_total INTEGER DEFAULT 0, note TEXT
    );
  `);
  // rounds 增加溯源字段（老库幂等升级）
  ensureColumn(db, 'rounds', 'source_file', 'TEXT');
  ensureColumn(db, 'rounds', 'candidates', 'TEXT');
}

export function seed(db: DatabaseSync): void {
  // 幂等：先清空
  for (const t of ['rounds','findings','probes','duels','probe_cases','decisions','stages','meta','agent_runs','pipeline_events','candidate_modules']) db.exec(`DELETE FROM ${t};`);

  const insRound = db.prepare('INSERT INTO rounds (id,title,phase,date,layer,summary,real_bugs,promoted,commit_hash,status,source_file,candidates) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const insFinding = db.prepare('INSERT INTO findings VALUES (?,?,?,?,?,?,?)');
  const insProbe = db.prepare('INSERT INTO probes (round_id,name,pass,total,note) VALUES (?,?,?,?,?)');
  const insDuel = db.prepare('INSERT INTO duels (from_side,to_side,round_id,finding_count,true_count,topic) VALUES (?,?,?,?,?,?)');
  const insCase = db.prepare('INSERT INTO probe_cases VALUES (?,?,?,?,?,?)');
  const insDecision = db.prepare('INSERT INTO decisions VALUES (?,?,?,?,?,?)');
  const insStage = db.prepare('INSERT INTO stages VALUES (?,?,?,?)');
  const insMeta = db.prepare('INSERT INTO meta VALUES (?,?)');
  const insRun = db.prepare('INSERT INTO agent_runs (id,round_id,side,phase,model,status,task_chars,tool_calls,completion_tokens,log_path,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const insEvent = db.prepare('INSERT INTO pipeline_events (round_id,stage,status,detail,created_at) VALUES (?,?,?,?,?)');
  const insCand = db.prepare('INSERT INTO candidate_modules (id,round_id,path,status,probes_pass,probes_total,note) VALUES (?,?,?,?,?,?,?)');

  const verdict = (r: { id: string }) => `codelens-${r.id.toLowerCase()}-verdict.md`;

  for (const r of ROUNDS) {
    insRound.run(r.id, r.title, r.phase, r.date, r.layer, r.summary, r.realBugs, r.promoted, r.commit ?? null, r.status, verdict(r), r.candidates ? JSON.stringify(r.candidates) : null);
    for (const f of r.findings) {
      insFinding.run(`${r.id}-${f.id}`, r.id, f.side, f.severity, f.summary, f.verdict, f.detail ?? null);
    }
    for (const p of r.probes) insProbe.run(r.id, p.name, p.pass, p.total, p.note ?? null);
    // 溯源：每轮六阶段流水线事件（来自真实裁决口径）
    for (const s of ['dispatch','write','duel','arbitrate','accept','push']) insEvent.run(r.id, s, 'done', `${r.id} · ${s} 阶段（真实裁决归档）`, r.date);
  }
  for (const d of DUELS) insDuel.run(d.from, d.to, d.round, d.findingCount, d.trueCount, d.topic);
  for (const c of PROBE_CASES) insCase.run(c.id, c.round, c.name, c.category, c.status, c.note);
  for (const d of DECISIONS) insDecision.run(d.id, d.round, d.problem, d.type, d.disposition, d.status);
  PIPELINE_STAGES.forEach((s, i) => insStage.run(s.key, s.label, s.desc, i));
  insMeta.run('generatedAt', META.generatedAt);
  insMeta.run('totals', JSON.stringify(META.totals));

  // L1 真实派单执行记录：双开对抗轮（模型 ID 来自 NVIDIA NIM BYOK 配置）
  const NIM = 'nvidia/nemotron-3-ultra-550b-a55b';
  for (const d of DUELS) {
    insRun.run(`run-${d.round}-${d.from}->${d.to}`, d.round, d.from, 'duel', NIM, 'done', 0, 0, 0, null, `${d.topic} · ${d.trueCount}/${d.findingCount} 真 finding`, '2026-11-29');
  }
  // 候选模块三态：从真实 commit 链提取（候选→promote→landed）
  const CANDIDATES = [
    { id: 'a12-monotonic', round: 'A-12', path: 'server/candidates/a121-monotonic-accept.candidate.ts', status: 'candidate', note: 'π 单调接受护栏' },
    { id: 'a13-orch', round: 'A-13', path: 'server/candidates/a13-orchestration.candidate.ts', status: 'candidate', note: 'Harness 编排层' },
    { id: 'a13-resmem', round: 'A-13', path: 'server/candidates/a13-resource-memory.candidate.ts', status: 'candidate', note: '资源/记忆治理层' },
    { id: 'a14-contract', round: 'A-14', path: 'server/candidates/a14-permission-contract.candidate.ts', status: 'promoted', note: '→ governance/permission-contract.ts' },
    { id: 'a14-audit', round: 'A-14', path: 'server/candidates/a14-decision-audit.candidate.ts', status: 'promoted', note: '→ governance/decision-audit.ts' },
    { id: 'a15-budget', round: 'A-15', path: 'server/candidates/a15-budget-guard.candidate.ts', status: 'candidate', note: '预算守卫自治（写真 46/46）' },
  ];
  for (const c of CANDIDATES) insCand.run(c.id, c.round, c.path, c.status, 0, 0, c.note);

  console.log(`Seeded: ${ROUNDS.length} rounds, ${META.totals.findings} findings, ${DUELS.length} duels, ${PROBE_CASES.length} probe cases, ${DUELS.length} agent_runs, ${CANDIDATES.length} candidates.`);
}

if (process.argv[1]?.includes('seed.ts')) {
  const db = openDb();
  createSchema(db);
  seed(db);
  db.close();
}
