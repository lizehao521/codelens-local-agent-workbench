/**
 * 应用本轮合并：takeTheirs（覆盖）+ addTheirs（新增）+ 三冲突融合。
 * 冲突：api-rsi-product.ts（取 theirs 转 CRLF）；package.json（ours+theirs 的 test:e2e）；server/package-lock.json（保留 ours）。
 */
const fs = require('node:fs');
const path = require('node:path');

const THEIRS = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-update-185406/codelens-local-agent-workbench-wokebuddy';
const OURS = 'C:/Users/Administrator/Desktop/Codelens';
const REPORT = 'C:/Users/Administrator/Desktop/Codelens/.self-upgrade/merge-report2.json';

const r = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
const files = [...r.takeTheirs, ...r.addTheirs].filter((f) => !f.startsWith('.self-upgrade/'));
let applied = 0, missing = [];
const missingFiles = [];
for (const f of files) {
  const src = path.join(THEIRS, f);
  const dst = path.join(OURS, f);
  if (!fs.existsSync(src)) { missing.push(f); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  applied++;
}
console.log('applied=' + applied + ' missing=' + missing.length + ' (of ' + files.length + ')');
if (missing.length) console.log('MISSING:', missing.join(', '));

// 冲突 1：api-rsi-product.ts —— theirs 内容（base+3 行超时改进），转 CRLF 保持本地风格
{
  const src = path.join(THEIRS, 'client/src/services/api-rsi-product.ts');
  const dst = path.join(OURS, 'client/src/services/api-rsi-product.ts');
  const content = fs.readFileSync(src, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  fs.writeFileSync(dst, content, 'utf8');
  console.log('conflict-1 api-rsi-product: theirs content, CRLF');
}
// 冲突 2：package.json —— ours + theirs 的 test:e2e
{
  const p = path.join(OURS, 'package.json');
  const ours = JSON.parse(fs.readFileSync(p, 'utf8'));
  const theirs = JSON.parse(fs.readFileSync(path.join(THEIRS, 'package.json'), 'utf8'));
  if (theirs.scripts && theirs.scripts['test:e2e'] && !ours.scripts['test:e2e']) {
    ours.scripts['test:e2e'] = theirs.scripts['test:e2e'];
    fs.writeFileSync(p, JSON.stringify(ours, null, 2) + '\n', 'utf8');
    console.log('conflict-2 package.json: test:e2e merged (version stays ' + ours.version + ')');
  } else console.log('conflict-2 package.json: no-op');
}
// 冲突 3：server/package-lock.json —— 保留 ours
console.log('conflict-3 server/package-lock.json: keep ours (pure version field)');