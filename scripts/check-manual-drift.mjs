#!/usr/bin/env node
/**
 * 手册漂移哨兵：检查 CODELENS-MANUAL.md 是否仍引用已知过时读数。
 *
 * 只读。exit 0 = 无已知漂移；1 = 有漂移；2 = 手册/包文件缺失。
 * 这不是「手册全文校验器」——只钉已知会让下一轮误判的过时短语与两个硬读数
 * （当前版本、注册工具数）。新增过时表述时把短语加进 STALE 并补一条判据。
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANUAL = join(ROOT, 'docs', 'agent', 'CODELENS-MANUAL.md');
const PKG = join(ROOT, 'server', 'package.json');
const TOOLS = join(ROOT, 'server', 'src', 'tools', 'builtin', 'index.ts');

const STALE = [
  ['调度未实现', '调度已接线（app.ts:199）；应改为已实现/受限描述'],
  ['Update 维仍是 0 题', '当前 Update 4 题'],
  ['verified 覆盖 13/25', '当前 63/63（320 行）'],
  ['工具清单停在 17 个', '当前 8080 已 25 个工具'],
  ['棘轮扫描盲区', 'SCAN_ROOTS 已 5 根（773 文件）'],
  ['账本历史仍稀', '当前 verified 63/63；早期条目 reconstructed'],
  ['Update/Memory 归属缺口', '当前 Update 4 / Memory 6，仍偏少但非 0'],
];

if (!existsSync(MANUAL) || !existsSync(PKG) || !existsSync(TOOLS)) {
  console.error('[ERR] 手册、package.json 或工具注册表缺失');
  process.exit(2);
}

const text = readFileSync(MANUAL, 'utf8');
const pkg = JSON.parse(readFileSync(PKG, 'utf8'));
const toolSrc = readFileSync(TOOLS, 'utf8');
const toolCount = (toolSrc.match(/^\s{2}\w+Tool,\s*$/gm) ?? []).length;

let failures = 0;

for (const [phrase, fix] of STALE) {
  if (text.includes(phrase)) {
    failures += 1;
    console.error(`[FAIL] 手册仍含过时短语「${phrase}」—— ${fix}`);
  }
}

if (!text.includes(pkg.version)) {
  failures += 1;
  console.error(`[FAIL] 手册未出现当前版本 ${pkg.version}`);
} else {
  console.log(`[PASS] 手册含当前版本 ${pkg.version}`);
}

const toolMention = /(\d+)\s*个内置工具/.exec(text);
if (!toolMention) {
  failures += 1;
  console.error('[FAIL] 手册缺少「N 个内置工具」读数');
} else if (Number(toolMention[1]) !== toolCount) {
  failures += 1;
  console.error(`[FAIL] 手册工具数 ${toolMention[1]} ≠ 注册表 ${toolCount}`);
} else {
  console.log(`[PASS] 手册工具数 ${toolCount}`);
}

if (failures === 0) {
  console.log('[PASS] 手册读数无已知漂移');
}
process.exit(failures ? 1 : 0);