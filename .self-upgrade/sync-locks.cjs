/** 同步各 package-lock.json 顶层与 packages[""] 的 version 到对应 manifest。 */
const fs = require('node:fs');
const path = require('node:path');
const root = 'C:/Users/Administrator/Desktop/Codelens';
const dirs = ['.', 'server', 'client', 'desktop'];
for (const d of dirs) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, d, 'package.json'), 'utf8'));
  const lockPath = path.join(root, d, 'package-lock.json');
  if (!fs.existsSync(lockPath)) { console.log(d + ': no lock, skip'); continue; }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  let changed = false;
  if (lock.version !== undefined && lock.version !== manifest.version) { lock.version = manifest.version; changed = true; }
  if (lock.packages && lock.packages[''] && lock.packages[''].version !== manifest.version) { lock.packages[''].version = manifest.version; changed = true; }
  if (changed) { fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8'); console.log(d + ': lock synced -> ' + manifest.version); }
  else console.log(d + ': lock already ' + manifest.version);
}