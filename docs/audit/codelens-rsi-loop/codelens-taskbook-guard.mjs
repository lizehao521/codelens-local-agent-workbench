#!/usr/bin/env node
/**
 * 派单任务书门禁（A-15 维修，D-44）
 *
 * 根因（2026-11-29 写真量化）：
 *   任务书 4.6~4.8KB → prompt 5.7k~21k tokens → 8192 completion 全烧在 reasoning
 *   → 最终输出被截断成 1 条「达到 max_tokens 上限」，等于白跑。
 *   精简到 1.5KB → completion 1.7~2.1k → 输出 97~108 条正常结论。
 *
 * 用法：
 *   node codelens-taskbook-guard.mjs <taskFile>          # 检查，超阈值 exit 2
 *   node codelens-taskbook-guard.mjs --selftest          # 自证（写真）
 *   node codelens-taskbook-guard.mjs --bytes 2500 <file> # 自定义阈值
 */
import { readFileSync } from 'node:fs';

export const DEFAULT_MAX_BYTES = 2500; // 1.5KB 成功 / 4.6KB 失败，取 2.5KB 留安全余量

/** 估算任务书的 token 数（CJK 约 1 字 1~2 token，ASCII 约 4 字符 1 token，保守取高）。 */
export function estimateTokens(text) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f]/g) || []).length;
  const ascii = text.length - cjk;
  return Math.ceil(cjk * 1.5 + ascii / 3.5);
}

/**
 * 检查任务书是否适合派单。
 * @returns {{ok:boolean; bytes:number; estTokens:number; reasons:string[]; suggestion:string}}
 */
export function checkTaskbook(text, maxBytes = DEFAULT_MAX_BYTES) {
  const bytes = Buffer.byteLength(text, 'utf8');
  const estTokens = estimateTokens(text);
  const reasons = [];
  if (bytes > maxBytes) reasons.push(`任务书 ${bytes} 字节 > 阈值 ${maxBytes}`);
  if (estTokens > 1800) reasons.push(`估算 ${estTokens} tokens > 1800（reasoning 烧光风险）`);
  // 检测会诱使模型展开长推理的模式
  const verbosePatterns = [
    [/语义.{0,6}按此推理|按给定语义|不要臆测源码细节/, '含"按语义推理"类指令，易诱发逐条展开'],
    [/类型层|端口层|架构分层/, '含架构分层描述，易诱发大段复述'],
    [/##\s*.{0,20}(语义|背景|纪律)/g, '分节过多，prompt 膨胀'],
  ];
  let sectionCount = 0;
  for (const [re, note] of verbosePatterns) {
    const m = text.match(re);
    if (m) {
      if (re.global) sectionCount += m.length;
      else reasons.push(note);
    }
  }
  if (sectionCount >= 3) reasons.push(`${sectionCount} 个分节标题，prompt 膨胀`);
  return {
    ok: reasons.length === 0,
    bytes,
    estTokens,
    reasons,
    suggestion: reasons.length
      ? '精简到 <2KB：只给函数清单 + 3 行攻击面 + 输出格式，禁复述源码；把细节挪到"按需查"附件'
      : '任务书长度合规，可派单',
  };
}

function selftest() {
  let pass = 0, fail = 0;
  const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗', m); } };
  const short = readFileSync('/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/a15-review-A2.md', 'utf8');
  const long = readFileSync('/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d81-dafac9ec8000/dispatch/a15-review-A.md', 'utf8');
  const r1 = checkTaskbook(short), r2 = checkTaskbook(long);
  ok(r1.ok, `1.5KB 精简任务书应通过（实际 ok=${r1.ok}, bytes=${r1.bytes}）`);
  ok(!r2.ok, `4.8KB 长任务书应拒绝（实际 ok=${r2.ok}, bytes=${r2.bytes}）`);
  ok(r2.reasons.length >= 2, `长任务书应给出多条原因（实际 ${r2.reasons.length}）`);
  ok(checkTaskbook('短').ok, '极短任务书通过');
  ok(checkTaskbook('中'.repeat(1300)).ok === false, '超长纯 ASCII 拒绝');
  ok(estimateTokens('hello') > 0 && estimateTokens('中文测试') > 0, 'token 估算为正');
  console.log(`门禁自证：${pass} PASS / ${fail} FAIL`);
  console.log(`精简版 ${r1.bytes}B≈${r1.estTokens}tok → ${r1.ok ? '放行' : '拒绝'}`);
  console.log(`长版 ${r2.bytes}B≈${r2.estTokens}tok → ${r2.ok ? '放行' : '拒绝'}：${r2.reasons.join('；')}`);
  process.exit(fail ? 1 : 0);
}

// main 守卫：被 import 时（dispatch4）只导出函数，不执行 CLI——否则会把派单参数误当文件名。
function main() {
  const args = process.argv.slice(2);
  if (args.includes('--selftest')) return selftest();
  const fileIdx = args[0] === '--bytes' ? 2 : 0;
  const file = args[fileIdx];
  const max = args[0] === '--bytes' ? Number(args[1]) : DEFAULT_MAX_BYTES;
  if (!file) { console.error('用法: node codelens-taskbook-guard.mjs <taskFile> [--bytes N] | --selftest'); process.exit(2); }
  const r = checkTaskbook(readFileSync(file, 'utf8'), max);
  console.log(`文件: ${file}`);
  console.log(`大小: ${r.bytes} 字节 / 估算 ${r.estTokens} tokens / 阈值 ${max}`);
  console.log(`结论: ${r.ok ? '✅ 可派单' : '⛔ 拒绝派单'}`);
  if (!r.ok) { console.log('原因:'); r.reasons.forEach(x => console.log('  - ' + x)); console.log('建议: ' + r.suggestion); }
  process.exit(r.ok ? 0 : 2);
}
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) main();
