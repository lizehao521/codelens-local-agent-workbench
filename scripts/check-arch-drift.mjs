#!/usr/bin/env node
/**
 * 架构文档漂移哨兵：检查历史架构文档是否标注了「以代码为准」，避免评审者据过时版本误判。
 * 只读。exit 0 = 无已知漂移；1 = 有漂移；2 = 文件缺失。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PKG = join(ROOT, 'server', 'package.json');
const MD = join(ROOT, 'docs', 'agent', 'phase2-architecture-detail.md');
const HTML = join(ROOT, 'docs', 'review-20261105', 'architecture-2026-11-05.html');

if (![PKG, MD, HTML].every(existsSync)) {
  console.error('[ERR] package.json 或架构文档缺失');
  process.exit(2);
}

const version = JSON.parse(readFileSync(PKG, 'utf8')).version;
const md = readFileSync(MD, 'utf8');
const html = readFileSync(HTML, 'utf8');
let failures = 0;

if (md.includes('版本：v2.1') && !md.includes('架构事实以代码为准')) {
  console.error(`[DRIFT] phase2 文档仍标 v2.1 且未指向代码（当前版本 ${version}）`);
  failures++;
}
if (/<title>CodeLens v2\.0/.test(html)) {
  console.error(`[DRIFT] 架构 HTML 标题仍为 v2.0（当前版本 ${version}）`);
  failures++;
}
if (!html.includes('当前架构事实以代码为准')) {
  console.error('[DRIFT] 架构 HTML 缺少「以代码为准」提示条');
  failures++;
}

if (failures > 0) {
  console.error(`[check-arch-drift] FAIL：${failures} 处漂移`);
  process.exit(1);
}
console.log(`[check-arch-drift] PASS：架构文档已标注以代码为准（当前版本 ${version}）`);
