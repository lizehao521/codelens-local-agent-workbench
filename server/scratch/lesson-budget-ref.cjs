// 参考实现：镜像 src/services/agent/lesson-budget.ts 的注入预算语义。
// 导出 selectInjections(lessons, budget, stats) -> { lessons, evicted, chars }。
// 关键不变量：lessons ≤ maxLessons、chars ≤ maxChars、lessons+evicted = 去重后的全部（不静默丢弃）。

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

function injectionChars(lessons) {
  return lessons.map((lesson, i) => renderLessonLine(i, lesson)).join('\n').length;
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
    // 首条例外：哪怕它单独越界也照样注入，避免空注入把闭环关掉。
    selected.push(row.lesson);
    chars = projected;
  }

  const selectedSet = new Set(selected);
  return {
    lessons: selected,
    evicted: ranked.filter((row) => !selectedSet.has(row.lesson)).map((row) => row.lesson),
    chars,
  };
}

module.exports = { selectInjections };
