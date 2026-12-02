const ref = require('./lesson-budget-ref.cjs').selectInjections;
const buggy = require('./lesson-budget-buggy.cjs').selectInjections;
function stats(ls) { return ls.map((l) => ({ lesson: l, passes: 1, fails: 0, injected: 0 })); }
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
const L20 = Array.from({ length: 20 }, (_, i) => `lesson-${i}`);
const L10 = Array.from({ length: 10 }, (_, i) => `lesson-${i}-` + 'x'.repeat(100));
const cases = [
  ['under_limit_kept', [L20, { maxLessons: 8, maxChars: 480 }, stats(L20)]],
  ['chars_trim_prefix', [L10, { maxLessons: 8, maxChars: 480 }, stats(L10)]],
  ['evicted_visible_no_silent_drop', [L20, { maxLessons: 8, maxChars: 480 }, stats(L20)]],
  ['full_view_under_budget', [['1', '2', '3'], { maxLessons: 8, maxChars: 480 }, stats(['1', '2', '3'])]],
  ['no_stats_full_injection', [L20, { maxLessons: 8, maxChars: 480 }, null]],
  ['new_budget_3', [L20, { maxLessons: 3, maxChars: 480 }, stats(L20)]],
  ['zero_budget_first_item_only', [L20, { maxLessons: 0, maxChars: 0 }, stats(L20)]],
];
function run(fn, c) {
  try { return fn(c[0], c[1], c[2]); } catch (e) { return { throw: e.message }; }
}
let refFail = 0, bugSurvived = 0;
for (const c of cases) {
  const r = run(ref, c[1]);
  if (r.throw) { refFail++; console.log('REF FAIL', c[0], r.throw); }
}
for (const c of cases) {
  const r = run(buggy, c[1]);
  const exp = run(ref, c[1]);
  if (eq(r, exp)) { bugSurvived++; console.log('BUGGY NOT KILLED by', c[0]); }
}
console.log('refFail=', refFail, 'buggySurvived=', bugSurvived, 'of', cases.length);
const s = run(ref, cases[2][1]);
console.log('sample (20L,8/480): lessons.len=', s.lessons.length, 'evicted.len=', s.evicted.length,
  'sum=', s.lessons.length + s.evicted.length, 'chars=', s.chars, 'first=', s.lessons[0]);
