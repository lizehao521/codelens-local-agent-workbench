// 缺陷实现（真实缺陷模式）：被裁剪掉的经验没有回填 evicted 列表 —— 超限裁剪
// 退化成「静默丢弃」，lessons + evicted < 全量。上游若把 evicted 当「本轮没注入
// 的全部」做记账/轮转，被丢弃的经验将永远拿不到 injected 样本（自证式饿死）。
// 这正是判据 update-inject-budget 第 4 条（lessons+evicted=全部）要拦的行为。

const NEUTRAL_SCORE = 0.5;
const PRIOR_STRENGTH = 2;

function nonNegative(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function normalizeLimit(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return v > 0 ? Math.floor(v) : 0;
}

function lessonScore(passes, fails) {
  const known = passes + fails;
  if (known <= 0) return NEUTRAL_SCORE;
  return (passes + 1) / (known + PRIOR_STRENGTH);
}

function renderLessonLine(index, lesson) {
  return `${index + 1}. ${lesson}`;
}

function compareRanked(a, b) {
  if (a.score !== b.score) return b.score - a.score;
  if (a.injected !== b.injected) return a.injected - b.injected;
  return a.lesson < b.lesson ? -1 : a.lesson > b.lesson ? 1 : 0;
}

function rankLessons(lessons, stats) {
  const byLesson = new Map();
  for (const stat of stats || []) byLesson.set(stat.lesson, stat);
  const seen = new Set();
  const out = [];
  for (const lesson of lessons) {
    if (seen.has(lesson)) continue;
    seen.add(lesson);
    const stat = byLesson.get(lesson);
    const passes = nonNegative(stat && stat.passes);
    const fails = nonNegative(stat && stat.fails);
    out.push({
      lesson,
      passes,
      fails,
      injected: nonNegative(stat && stat.injected),
      score: lessonScore(passes, fails),
    });
  }
  return out.sort(compareRanked);
}

function selectInjections(lessons, budget, stats) {
  const maxLessons = normalizeLimit(budget && budget.maxLessons);
  const maxChars = normalizeLimit(budget && budget.maxChars);
  const ranked = rankLessons(lessons, stats);

  const selected = [];
  let chars = 0;
  for (const row of ranked) {
    if (maxLessons > 0 && selected.length >= maxLessons) break;
    const lineChars = renderLessonLine(selected.length, row.lesson).length;
    const projected = selected.length === 0 ? lineChars : chars + 1 + lineChars;
    if (selected.length > 0 && maxChars > 0 && projected > maxChars) break;
    selected.push(row.lesson);
    chars = projected;
  }

  // 缺陷：只返回 lessons，没有把 ranked 中未被选中的回填进 evicted。
  return { lessons: selected, evicted: [], chars };
}

module.exports = { selectInjections };
