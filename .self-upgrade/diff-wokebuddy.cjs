const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const OLD = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-merge-083127/codelens-local-agent-workbench-wokebuddy';
const NEW = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-update-185406/codelens-local-agent-workbench-wokebuddy';
const EXCLUDE = [/^node_modules(\/|$)/, /^dist(\/|$|-)/, /^\.git(\/|$)/, /^server\/data(\/|$)/, /^server\/workspace(\/|$)/, /^\.self-upgrade\/loop(\/|$|-)/];

function walk(root) {
  const out = new Map();
  (function rec(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (EXCLUDE.some((re) => re.test(r))) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) rec(p, r);
      else out.set(r.replace(/\\/g, '/'), crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16));
    }
  })(root, '');
  return out;
}

const o = walk(OLD), n = walk(NEW);
const added = [], modified = [], removed = [];
for (const [f, h] of n) {
  if (!o.has(f)) added.push(f);
  else if (o.get(f) !== h) modified.push(f);
}
for (const f of o.keys()) if (!n.has(f)) removed.push(f);
console.log('added=' + added.length + ' modified=' + modified.length + ' removed=' + removed.length);
console.log('--- ADDED ---'); added.forEach((f) => console.log(' +', f));
console.log('--- MODIFIED ---'); modified.forEach((f) => console.log(' M', f));
console.log('--- REMOVED ---'); removed.forEach((f) => console.log(' -', f));