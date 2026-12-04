/**
 * 靶子调用识别与 A2.6 参数一致性（从 auto-adopt 抽出）。
 *
 * 抽出原因：给函数模块靶子补 A2.5/A2.6 支持会让 auto-adopt.ts 涨过行数棘轮上限，
 * 而棘轮「只许缩不许涨」。把纯文本解析逻辑放这里，auto-adopt 只保留调用。
 */

/** 靶子源码里导出的函数名（function 声明或 const/let 绑定）。 */
function exportedFunctionNames(targetSrc: string): string[] {
  const names = new Set<string>();
  for (const m of targetSrc.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]!);
  for (const m of targetSrc.matchAll(/export\s+(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]!);
  return [...names];
}

/**
 * 探针是否真的调用了靶子的某个导出函数（支持 `import { foo as bar }` 别名与二次别名）。
 *
 * 工具靶子走 `handler(`；函数模块靶子（如 expression-parser）导出的是普通函数，
 * 探针会 import 后调用（`const evaluate = evaluateExpression as ...; evaluate(...)`）。
 * 若只认 `handler(`，这类靶子会在 A2.5 被误拒（实测 calc-radix-constant-shadowing）。
 */
export function probeCallsTarget(probeSrc: string, targetSrc?: string): boolean {
  if (!targetSrc) return false;
  const exports = exportedFunctionNames(targetSrc);
  if (exports.length === 0) return false;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 允许包裹断言调用：`(resolveInSandbox as any)(root, name)` —— 导出名后是 ` as T)` 再 `(`，
// 旧正则只认 `name!(` 会漏判（实测 path-jail-dotdot-prefix-false-reject）。
  const called = (name: string) => new RegExp(`\\b${esc(name)}\\s*(?:as\\s+[^()\\n]*)?\\)*\\s*!?\\(`).test(probeSrc);
  if (exports.some(called)) return true;
  for (const m of probeSrc.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"][^'"]+['"]/g)) {
    for (const part of m[1]!.split(',')) {
      const seg = part.trim();
      if (!seg) continue;
      const [origRaw, aliasRaw] = seg.split(/\s+as\s+/);
      const orig = origRaw!.trim();
      const local = (aliasRaw ?? origRaw)!.trim();
      if (exports.includes(orig) && called(local)) return true;
    }
  }
  // 二次别名：`import { evaluateExpression }` 后 `const evaluate = evaluateExpression as ...`，再 `evaluate(...)`。
  for (const m of probeSrc.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g)) {
    const local = m[1]!;
    const rhs = m[2]!;
    if (exports.some((e) => new RegExp(`\\b${esc(e)}\\b`).test(rhs)) && called(local)) return true;
  }
  return false;
}

export interface CallSite {
  tool: string;
  keys: string[];
}

/** 从 `X.handler!(...)` 的起始位置扫出第一个对象字面量（平衡括号，跳过字符串）。 */
function firstArgObject(src: string, from: number): string | null {
  const open = src.indexOf('{', from);
  if (open < 0) return null;
  let depth = 0;
  let quote = '';
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(open + 1, i); }
  }
  return null;
}

function callSites(src: string): CallSite[] {
  const out: CallSite[] = [];
  for (const m of src.matchAll(/([A-Za-z_$][\w$]*)!?\.handler\s*!?\s*\(/g)) {
    const from = (m.index ?? 0) + m[0]!.length;
    const body = firstArgObject(src, from);
    if (body === null) continue;
    const keys = [...body.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)].map((x) => x[1] ?? '').filter(Boolean);
    out.push({ tool: m[1] ?? '', keys: [...new Set(keys)].sort() });
  }
  return out;
}

/**
 * A2.6 探针/判据参数一致性：比对「工具变量名 + 第一个参数对象的键集合」，不比值。
 * 键集合不同（判据全用 args、探针把命令行塞进 command）说明不是同一种调用方式，必须拒。
 */
export function argsConsistencyCheck(candidateSrc: string, probeSrc: string, targetSrc?: string): { ok: boolean; reason: string } {
  // 「通用安全断言」模板拼接在判据末尾；它的越界调用是模板产物、不代表模型行为口径。
  // 排除后纯函数靶子（判据只测导出的纯函数）才能落入下面的函数模块兜底分支。
  const tmplAt = candidateSrc.indexOf('通用安全断言');
  const behaviorSrc = tmplAt >= 0 ? candidateSrc.slice(0, tmplAt) : candidateSrc;
  const c = callSites(behaviorSrc);
  const p = callSites(probeSrc);
  if (c.length === 0) {
    // 函数模块靶子（无 `X.handler(` 调用点）：改用「探针确调用了靶子导出函数」作一致性证据。
    // targetSrc 必须是靶子源码（allowed），判据只 import 靶子、不含 export，用它判会恒 false。
    if (probeCallsTarget(probeSrc, targetSrc)) {
      return { ok: true, reason: 'A2.6 函数模块靶子：探针调用了候选导出的函数，口径一致' };
    }
    return { ok: false, reason: '判据里没有可比对的字面量参数 —— 请把传给 handler 的参数写成对象字面量（或让探针调用靶子导出的函数）' };
  }
  if (p.length === 0) return { ok: false, reason: '探针里没有可比对的字面量参数' };
  const sig = (x: CallSite): string => `${x.tool}(${x.keys.join(',')})`;
  const cSigs = new Set(c.map(sig));
  const matched = p.find((x) => cSigs.has(sig(x)));
  if (matched) return { ok: true, reason: `A2.6 参数口径一致（${sig(matched)}）` };

  // 部分一致：同一工具、共享 ≥2 个键、但两边各有独有键 → 测的是同一工具的不同分支。
  const partial = p.find((px) =>
    c.some((cx) => {
      if (px.tool !== cx.tool) return false;
      const shared = px.keys.filter((k) => cx.keys.includes(k)).length;
      const probeOnly = px.keys.some((k) => !cx.keys.includes(k));
      const judgeOnly = cx.keys.some((k) => !px.keys.includes(k));
      return shared >= 2 && probeOnly && judgeOnly;
    }),
  );
  if (partial) {
    const cx = c.find((x) => x.tool === partial.tool && x.keys.filter((k) => partial.keys.includes(k)).length >= 2);
    const shared = cx ? cx.keys.filter((k) => partial.keys.includes(k)) : [];
    return { ok: true, reason: `A2.6 参数口径部分一致（同一工具 ${partial.tool}，共享 ${shared.join(',')}；探针与判据各测不同分支）` };
  }

  return { ok: false, reason: `探针与判据的调用口径不一致：判据 ${c.map(sig).join(' / ')}；探针 ${p.map(sig).join(' / ')}` };
}