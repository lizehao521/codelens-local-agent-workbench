#!/usr/bin/env node
/**
 * 缺陷守护脚本 —— WorkBuddy「记录与守护」职责
 *
 * 三种用法：
 *   node guard.mjs --baseline   记录基线：测试文件哈希 + 47 条用例的当前 PASS/FAIL
 *   node guard.mjs --verify     复核：比对测试断言文件哈希未被篡改 + 复跑，输出每条 ID 红转绿情况
 *   node guard.mjs --report     仅复跑并打印当前 47 条状态摘要
 *
 * 守护原则：
 *  - 测试断言/*.test.cjs 是判据，禁止被改（哈希比对，改了即判 TAMPERED）。
 *  - impl.cjs 顶部规范注释禁止被改（哈希比对注释段）。
 *  - 修复只能改 impl.cjs 函数体；47 条由红转绿且无回归 = 闭环。
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');           // /workspace/hermes-codelens-test
const BASELINE = path.join(HERE, 'baseline.json');
const MODULES = ['slugify', 'to_roman', 'parse_query', 'json_patch'];

// 47 条失败用例名 → ID 映射（与 缺陷问题清单.md 一致）
const FAIL_MAP = {
  slugify: [
    ['基本转小写','SLG-01'],['非字母数字折叠成单个连字符','SLG-02'],['去掉首尾连字符','SLG-03'],
    ['混合情况','SLG-04'],['只有非字母数字','SLG-05'],['单个字符','SLG-06'],['数字和字母混合','SLG-07'],
  ],
  to_roman: [
    ['基本数字 1-10','ROM-01'],['减法记法 - 40, 90, 400, 900','ROM-02'],['复合数字','ROM-03'],
    ['最大值 3999','ROM-04'],['0 应抛出包含 range 的错误','ROM-05'],['负数 应抛出包含 range 的错误','ROM-06'],
    ['4000 应抛出包含 range 的错误','ROM-07'],['大于 3999 的数字 应抛出包含 range 的错误','ROM-08'],
    ['非整数 应抛出包含 range 的错误','ROM-09'],['非数字输入 应抛出包含 range 的错误','ROM-10'],
  ],
  parse_query: [
    ['允许以 ? 开头','QRY-01'],['空段跳过','QRY-02'],['只在第一个 = 处切分','QRY-03'],
    ['没有 = 的段视为键存在、值为空串','QRY-04'],['键和值都做 decodeURIComponent','QRY-05'],
    ['+ 视为空格','QRY-06'],['空字符串','QRY-07'],['只有 ?','QRY-08'],['只有键没有值','QRY-09'],
    ['多个特殊字符','QRY-10'],['null 输入','QRY-11'],['undefined 输入','QRY-12'],['数字输入','QRY-13'],
  ],
  json_patch: [
    ['add 到数组 - 在下标前插入','PCH-01'],['add 到数组 - - 表示追加到末尾','PCH-02'],
    ['add 到数组 - 下标 0 插入到开头','PCH-03'],['test 失败 - 值不匹配应抛出错误','PCH-04'],
    ['路径包含 ~1 还原为 /','PCH-05'],['路径包含 ~0 还原为 ~','PCH-06'],
    ['非法转义 ~ 后面不是 0 或 1 应抛出错误','PCH-07'],['空指针指向整个文档','PCH-08'],
    ['add 到不存在的对象路径应抛出错误','PCH-09'],['remove 不存在的键应抛出错误','PCH-10'],
    ['replace 不存在的键应抛出错误','PCH-11'],['remove 不存在的数组下标应抛出错误','PCH-12'],
    ['replace 不存在的数组下标应抛出错误','PCH-13'],['add 数组下标超过长度应抛出错误','PCH-14'],
    ['add 负数下标应抛出错误','PCH-15'],['不支持的操作应抛出错误','PCH-16'],['move 操作不支持','PCH-17'],
  ],
};

function sha(s) { return createHash('sha256').update(s).digest('hex').slice(0, 16); }

function specStatuses(mod) {
  const file = path.join(ROOT, mod, `${mod}.test.cjs`);
  let out;
  try {
    out = execFileSync(process.execPath, ['--test', '--test-reporter=spec', file], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    out = String(e.stdout || '');
  }
  const pass = new Set(), fail = new Set();
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*([✔✖])\s+(.+?)(?:\s*\(\d[\d.]*ms\))?\s*$/);
    if (!m) continue;
    (m[1] === '✔' ? pass : fail).add(m[2].trim());
  }
  return { pass, fail };
}

function specCommentHash(mod) {
  const src = readFileSync(path.join(ROOT, mod, 'impl.cjs'), 'utf8');
  // 取开头连续注释块（规范来源），禁止被改
  const block = src.match(/^\/\*\*[\s\S]*?\*\//);
  return block ? sha(block[0]) : 'NO_COMMENT';
}

function testHash(mod) {
  return sha(readFileSync(path.join(ROOT, mod, `${mod}.test.cjs`), 'utf8'));
}

function snapshot() {
  const modules = {};
  for (const m of MODULES) {
    const { pass, fail } = specStatuses(m);
    modules[m] = {
      testHash: testHash(m),
      specCommentHash: specCommentHash(m),
      cases: Object.fromEntries(FAIL_MAP[m].map(([name, id]) => [id, fail.has(name) ? 'FAIL' : pass.has(name) ? 'PASS' : 'MISSING'])),
      allFailNames: [...fail],
    };
  }
  return modules;
}

const TOTAL_IDS = Object.values(FAIL_MAP).flat().length; // 47

function cmdBaseline() {
  const snap = snapshot();
  writeFileSync(BASELINE, JSON.stringify({ createdAt: new Date().toISOString(), totalIds: TOTAL_IDS, modules: snap }, null, 2));
  const failCount = Object.values(snap).reduce((a, m) => a + Object.values(m.cases).filter(v => v === 'FAIL').length, 0);
  console.log(`[BASELINE] 已记录 ${Object.keys(snap).length} 模块 / ${TOTAL_IDS} 缺陷ID / 当前 FAIL ${failCount}`);
  console.log(`[BASELINE] 文件: ${BASELINE}`);
}

function cmdVerify() {
  if (!existsSync(BASELINE)) { console.error('[VERIFY] 缺少 baseline.json，请先 --baseline'); process.exit(2); }
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const now = snapshot();
  let tampered = 0, turnedGreen = 0, stillRed = 0, regression = 0;
  for (const m of MODULES) {
    if (now[m].testHash !== base.modules[m].testHash) {
      console.log(`[TAMPERED] ${m}.test.cjs 哈希变化（${base.modules[m].testHash} → ${now[m].testHash}）—— 判据被篡改！`);
      tampered++;
    }
    if (now[m].specCommentHash !== base.modules[m].specCommentHash) {
      console.log(`[TAMPERED] ${m}/impl.cjs 规范注释被改（${base.modules[m].specCommentHash} → ${now[m].specCommentHash}）！`);
      tampered++;
    }
    for (const [id, before] of Object.entries(base.modules[m].cases)) {
      const after = now[m].cases[id];
      if (before === 'FAIL' && after === 'PASS') { turnedGreen++; }
      else if (before === 'FAIL' && after === 'FAIL') { stillRed++; console.log(`[OPEN] ${id} 仍为 FAIL`); }
      else if (before === 'FAIL' && after === 'MISSING') { regression++; console.log(`[REGRESSION] ${id} 用例消失`); }
    }
  }
  console.log(`\n=== 守护结论 ===`);
  console.log(`判据篡改: ${tampered}（必须为 0）`);
  console.log(`红转绿: ${turnedGreen} / ${TOTAL_IDS}`);
  console.log(`仍为红: ${stillRed}`);
  console.log(`用例缺失/回归: ${regression}（必须为 0）`);
  console.log(`闭环: ${turnedGreen === TOTAL_IDS && tampered === 0 && regression === 0 ? '✅ 全部 47 条已修复并复核通过' : '❌ 未闭环'}`);
  process.exit(tampered === 0 && regression === 0 && stillRed === 0 ? 0 : 1);
}

function cmdReport() {
  const snap = snapshot();
  let pass = 0, fail = 0;
  for (const m of MODULES) {
    const v = Object.values(snap[m].cases);
    const p = v.filter(x => x === 'PASS').length, f = v.filter(x => x === 'FAIL').length;
    pass += p; fail += f;
    console.log(`${m.padEnd(12)} PASS ${String(p).padStart(2)} / FAIL ${String(f).padStart(2)}`);
  }
  console.log(`合计 47 缺陷: PASS ${pass} / FAIL ${fail}`);
}

const cmd = process.argv[2];
if (cmd === '--baseline') cmdBaseline();
else if (cmd === '--verify') cmdVerify();
else if (cmd === '--report') cmdReport();
else { console.error('用法: node guard.mjs --baseline | --verify | --report'); process.exit(2); }
