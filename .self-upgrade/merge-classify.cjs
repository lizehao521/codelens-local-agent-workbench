/**
 * 三方合并分类器：base=main@eebf4a8 / ours=本地工作区(2.45.0) / theirs=wokebuddy
 * 只分类不动盘；排除运行态与依赖目录。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-merge-083127/codelens-local-agent-workbench-main';
const THEIRS = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-merge-083127/codelens-local-agent-workbench-wokebuddy';
const OURS = 'C:/Users/Administrator/Desktop/Codelens';
const OUT = 'C:/Users/Administrator/Desktop/Codelens/.self-upgrade/merge-report.json';

const EXCLUDE = [/^node_modules(\/|\\|$)/, /^dist(\/|\\|-)/, /^\.git(\/|\\|$)/, /^server\/data(\/|\\|$)/, /^server\/workspace(\/|\\|$)/];

function walk(root) {
  const out = new Map();
  (function rec(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (EXCLUDE.some((re) => re.test(r))) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) rec(p, r);
      else out.set(r.replace(/\\/g, '/'), sha(p));
    }
  })(root, '');
  return out;
}
function sha(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
}

const base = walk(BASE);
const ours = walk(OURS);
const theirs = walk(THEIRS);

const all = new Set([...base.keys(), ...ours.keys(), ...theirs.keys()]);
const report = { takeTheirs: [], addTheirs: [], conflict: [], oursOnly: [], identical: [], stats: {} };

for (const f of [...all].sort()) {
  const b = base.get(f), o = ours.get(f), t = theirs.get(f);
  if (t === undefined) { if (o !== undefined) report.oursOnly.push(f); continue; }        // theirs 没有：ours 独有 → 保留
  if (b === undefined) {                                                                   // theirs 新增
    if (o === undefined) report.addTheirs.push(f);
    else if (o !== t) report.conflict.push({ f, why: 'theirs新增 vs ours新增不同' });
    else report.identical.push(f);
    continue;
  }
  if (t === b) continue;                                                                   // theirs 未动
  if (o === b) report.takeTheirs.push(f);                                                  // ours 未动 → 取 theirs
  else if (o !== t) report.conflict.push({ f, why: '双方都改' });
  else report.identical.push(f);
}

report.stats = {
  takeTheirs: report.takeTheirs.length, addTheirs: report.addTheirs.length,
  conflict: report.conflict.length, oursOnly: report.oursOnly.length,
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8');
console.log('stats:', JSON.stringify(report.stats));
console.log('--- conflicts ---');
for (const c of report.conflict) console.log(' ', c.why, '::', c.f);
console.log('--- takeTheirs sample ---');
for (const f of report.takeTheirs.slice(0, 12)) console.log(' ', f);
console.log('--- addTheirs sample ---');
for (const f of report.addTheirs.slice(0, 12)) console.log(' ', f);
console.log('--- oursOnly sample ---');
for (const f of report.oursOnly.slice(0, 12)) console.log(' ', f);