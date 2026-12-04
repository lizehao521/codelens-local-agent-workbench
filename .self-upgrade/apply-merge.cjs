/**
 * 应用三方合并：takeTheirs（覆盖）+ addTheirs（新增），排除 .self-upgrade 账本（单独 append-only 合并）。
 */
const fs = require('node:fs');
const path = require('node:path');

const THEIRS = 'C:/Users/ADMINI~1/AppData/Local/Temp/codelens-merge-083127/codelens-local-agent-workbench-wokebuddy';
const OURS = 'C:/Users/Administrator/Desktop/Codelens';
const REPORT = 'C:/Users/Administrator/Desktop/Codelens/.self-upgrade/merge-report.json';

const r = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
const files = [...r.takeTheirs, ...r.addTheirs].filter((f) => !f.startsWith('.self-upgrade/'));
let applied = 0, missing = 0;
for (const f of files) {
  const src = path.join(THEIRS, f);
  const dst = path.join(OURS, f);
  if (!fs.existsSync(src)) { console.log('MISSING in theirs:', f); missing++; continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  applied++;
}
console.log('applied=' + applied + ' missing=' + missing + ' (of ' + files.length + ')');
// theirs 的 .self-upgrade 新文件单独列出（账本合并阶段处理）
const selfUp = [...r.addTheirs, ...r.takeTheirs].filter((f) => f.startsWith('.self-upgrade/'));
console.log('theirs .self-upgrade files (defer):', JSON.stringify(selfUp));