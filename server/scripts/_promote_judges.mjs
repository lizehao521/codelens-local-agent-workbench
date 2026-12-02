import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SERVER = 'C:\\Users\\Administrator\\Desktop\\Codelens\\server';
const CANDIDATES = path.join(SERVER, 'candidates');
const JUDGE_DIR = path.join(SERVER, 'tests', 'self-upgrade');

// 4 个新任务的 judge 落点（与 tasks.json 片段一致）
const targets = [
  { id: 'context-compaction-retry', judge: 'tests/self-upgrade/context-compaction-retry.test.ts' },
  { id: 'fs-write-json-escape-recovery', judge: 'tests/self-upgrade/fs-write-json-escape-recovery.test.ts' },
  { id: 'checkpoint-disabled-noise', judge: 'tests/self-upgrade/checkpoint-disabled-noise.test.ts' },
  { id: 'convergence-blind-to-failure-loops', judge: 'tests/self-upgrade/convergence-blind-to-failure-loops.test.ts' },
];

// 复刻 auto-adopt.ts 的 relocateImports：candidates/ 下 ../src/ → tests/self-upgrade/ 下 ../../src/
function relocateImports(code) {
  const PH = '\u0000';
  return code
    .replaceAll('../../src/', `${PH}src/`)
    .replaceAll('../src/', '../../src/')
    .replaceAll('../client/', '../../client/')
    .replaceAll(`${PH}src/`, '../../src/');
}

if (!existsSync(JUDGE_DIR)) mkdirSync(JUDGE_DIR, { recursive: true });

let ok = 0;
for (const t of targets) {
  const src = path.join(CANDIDATES, `${t.id}.candidate.ts`);
  if (!existsSync(src)) {
    console.log(`MISSING candidate: ${src}`);
    continue;
  }
  const dest = path.join(SERVER, t.judge);
  const content = relocateImports(readFileSync(src, 'utf8'));
  writeFileSync(dest, content, 'utf8');
  console.log(`promoted: ${t.id} -> ${t.judge} (${content.length} bytes)`);
  ok++;
}
console.log(`total promoted: ${ok}/${targets.length}`);