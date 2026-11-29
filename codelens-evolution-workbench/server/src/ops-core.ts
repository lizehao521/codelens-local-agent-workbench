/**
 * L2 可操作能力核心（纯函数，写真可测）。
 * 职责：verdict 裁决报告解析、任务书组装、派单命令安全校验。
 * 安全原则：不做进程执行、不接受 key 注入、路径白名单——router 层才做 IO 装配。
 */

export type VerdictKind = '真 bug' | '修复' | '驳回' | '设计确认' | '误报' | '降级观察' | '对抗真 finding' | '观察' | '已记录';

export interface ParsedFinding {
  id: string;
  side: 'A' | 'B' | '督导';
  severity: string;
  summary: string;
  verdict: string;
  kind: VerdictKind | '未分类';
}

export interface ParsedVerdict {
  title: string;
  findings: ParsedFinding[];
  probes: { pass: number; total: number }[];
  commitHashes: string[];
  counts: Record<string, number>;
}

const KIND_ORDER: VerdictKind[] = ['真 bug', '修复', '驳回', '设计确认', '误报', '降级观察', '对抗真 finding', '观察', '已记录'];

/** 判定裁决文本属于哪一类（按优先级：真 bug > 修复 > 驳回 > ...）。 */
export function classifyVerdict(text: string): VerdictKind | '未分类' {
  const rules: [VerdictKind, RegExp][] = [
    ['真 bug', /真\s*bug|确认真\s*bug|已修复.*真/],
    ['修复', /^\*\*?修复|已修复|修复[：:]/],
    ['驳回', /驳回|误报/],
    ['设计确认', /设计确认|已记录权衡|架构决定|结案.*维持现状/],
    ['降级观察', /降级观察|观察项|待排期|待授权/],
    ['对抗真 finding', /对抗真\s*finding/],
    ['观察', /观察/],
    ['已记录', /已记录|写真确认/],
  ];
  for (const [kind, re] of rules) if (re.test(text)) return kind;
  return '未分类';
}

/** 从一行 markdown 表格解析 finding。形如 | A-1 | Critical | xxx | **真 bug**：yyy | */
export function parseFindingRow(line: string): ParsedFinding | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const cells = trimmed.split('|').map(c => c.trim()).filter((c, i, arr) => !(i === 0 && c === '') && !(i === arr.length - 1 && c === ''));
  if (cells.length < 3) return null;
  // 识别 id：A-N / B-N / 督导-N / 纯数字(督导自审，如 A-15 对抗表)
  const labeled = cells[0].match(/^(A|B|督导)[-－]?(\d+)$/);
  const numeric = /^\d+$/.test(cells[0]) ? cells[0] : null;
  if (!labeled && !numeric) return null;
  const severity = labeled ? (cells[1] ?? '') : '观察';
  const summary = labeled ? (cells[2] ?? '') : (cells[1] ?? '');
  // labeled: 前3列后是裁决；纯数字表: 第2列是攻击描述，最后一列才含裁决关键词
  const verdictText = labeled ? (cells.slice(3).join(' ') || cells[2]) : cells.slice(2).join(' ');
  // 纯数字表（督导自审）必须含裁决关键词，避免误匹配普通数字统计表
  if (!labeled && classifyVerdict(verdictText) === '未分类') return null;
  const side = (labeled ? (labeled[1] === '督导' ? '督导' : labeled[1]) : '督导') as ParsedFinding['side'];
  const num = labeled ? labeled[2] : numeric;
  return {
    id: `${side}-${num}`,
    side,
    severity,
    summary,
    verdict: verdictText.replace(/\*\*/g, '').slice(0, 300),
    kind: classifyVerdict(verdictText),
  };
}

/** 解析整份裁决报告。 */
export function parseVerdict(markdown: string): ParsedVerdict {
  const lines = markdown.split(/\r?\n/);
  const title = lines.find(l => l.startsWith('# '))?.replace(/^#\s*/, '').trim() ?? '未命名裁决';
  const findings: ParsedFinding[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const f = parseFindingRow(line);
    if (f && !seen.has(f.id)) { seen.add(f.id); findings.push(f); }
  }
  // 探针：形如 51/51、17/17（但排除 2424 之类全量验收数字）
  const probes: { pass: number; total: number }[] = [];
  const probeSeen = new Set<string>();
  for (const m of markdown.matchAll(/(\d{1,4})\s*\/\s*(\d{1,4})/g)) {
    const pass = Number(m[1]), total = Number(m[2]);
    const key = `${pass}/${total}`;
    if (pass === total && pass <= 800 && total <= 800 && !probeSeen.has(key)) { probeSeen.add(key); probes.push({ pass, total }); }
  }
  const commitHashes = Array.from(new Set(Array.from(markdown.matchAll(/\b[0-9a-f]{7,40}\b/g)).map(m => m[0])));
  const counts: Record<string, number> = {};
  for (const k of KIND_ORDER) counts[k] = findings.filter(f => f.kind === k).length;
  counts['未分类'] = findings.filter(f => f.kind === '未分类').length;
  return { title, findings, probes, commitHashes, counts };
}

/** 任务书组装：把零工具派单纪律固化成模板（A/B 对称）。 */
export function buildTaskBook(opts: {
  round: string;
  topic: string;
  targetModule: string;
  sourceCode: string;
  role: 'A' | 'B';
  constraints?: string[];
}): string {
  const opponent = opts.role === 'A' ? 'B' : 'A';
  const goal = opts.role === 'A'
    ? `你是实现者 A。基于下方源码编写 ${opts.targetModule} 的改进实现，遵守架构分层与 fail-closed。`
    : `你是审判者 B。针对实例 ${opponent} 在 ${opts.targetModule} 的实现，找出可证伪的正确性缺口（追调用方，拒绝对策性误报）。`;
  const discipline = [
    '严格零工具调用：源码已贴在任务书内，不要再调用任何文件/网络工具。',
    '最多 6 条 finding，每条 evidence ≤ 60 字，少写 reasoning。',
    '输出严格 JSON：只输出 {findings:[...], self_assessment:"..."}，键名逐字保留。',
    ...(opts.constraints ?? []),
  ];
  return [
    `# ${opts.round} 对抗派单 · 角色 ${opts.role}`,
    `主题：${opts.topic}`,
    '', goal, '',
    '## 输出纪律',
    ...discipline.map(d => `- ${d}`),
    '', '## 目标源码', '```ts', opts.sourceCode, '```',
  ].join('\n');
}

const SAFE_TASK_RE = /^[\w./-]+\.md$/;

/** 派单任务书路径白名单：只允许工作区/artifact 下的 .md 文件。 */
export function isSafeTaskFile(path: string, roots: string[]): boolean {
  if (!SAFE_TASK_RE.test(path)) return false;
  return roots.some(root => {
    const normalized = path.replace(/\\/g, '/');
    return normalized.startsWith(root.replace(/\\/g, '/')) || !normalized.includes('..');
  });
}
