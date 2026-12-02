const ref = require('./lesson-budget-ref.cjs').selectInjections;
function J(x) { return JSON.stringify(x); }
const L20 = Array.from({ length: 20 }, (_, i) => 'l' + i);
const L10 = Array.from({ length: 10 }, (_, i) => 'l' + i);
const LONG = ['a-xxxxxxxxxx', 'b-xxxxxxxxxx', 'c-xxxxxxxxxx', 'd-xxxxxxxxxx', 'e-xxxxxxxxxx', 'f-xxxxxxxxxx', 'g-xxxxxxxxxx', 'h-xxxxxxxxxx'];
const out = {
  under_limit_kept: ref(L20.slice(0, 8), { maxLessons: 8, maxChars: 480 }),
  evicted_no_silent_drop: ref(L20, { maxLessons: 8, maxChars: 480 }),
  new_budget_3: ref(L10, { maxLessons: 3, maxChars: 480 }),
  chars_gate_480: ref(LONG, { maxLessons: 8, maxChars: 480 }),
  no_silent_drop_20: ref(L20, { maxLessons: 8, maxChars: 480 }),
};
for (const k of Object.keys(out)) {
  console.log(k, '=', J(out[k]));
}
