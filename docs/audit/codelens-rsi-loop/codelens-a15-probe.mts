/** A-15 督导写真探针 —— 预算守卫自治内核（候选文件实跑）。 */
import {
  isValidBudget, isValidUsage, isValidRequest, remaining, isExhausted, usageRatio,
  preflight, consume, velocityBreaker, coolDown, loopDetector, attenuateBudget,
  DEGRADE_RATIO, type Budget, type Usage, type SpendRequest,
} from '/workspace/codelens-local-agent-workbench/server/candidates/a15-budget-guard.candidate.ts';

let pass = 0, fail = 0;
const ok = (cond: boolean, name: string) => {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗ FAIL:', name); }
};
const B: Budget = { tokens: 100, costUnits: 100, toolCalls: 10, wallClockMs: 1000 };
const U: Usage = { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 };
const R = (t = 1, c = 1, tc = 1, ms = 10): SpendRequest => ({ tokens: t, costUnits: c, toolCalls: tc, elapsedMs: ms });

console.log('\n[A-15 写真探针 · 预算守卫自治]');

// 1. 输入校验 fail-closed
console.log('— 输入校验 fail-closed —');
ok(isValidBudget(B), '合法预算通过');
ok(!isValidBudget({ ...B, tokens: -1 }), '负数预算拒绝');
ok(!isValidBudget({ ...B, tokens: 1.5 }), '非整数预算拒绝');
ok(!isValidBudget({ ...B, tokens: NaN }), 'NaN 预算拒绝');
ok(!isValidBudget({ ...B, tokens: Infinity }), 'Infinity 预算拒绝');
ok(isValidUsage(U) && isValidRequest(R()), '合法 usage/request 通过');
ok(!isValidRequest({ ...R(), tokens: -1 }), '负 token 请求拒绝');

// 2. 剩余与耗尽
console.log('— 剩余/耗尽 —');
const used50: Usage = { tokens: 50, costUnits: 40, toolCalls: 5, elapsedMs: 300 };
ok(remaining(B, used50).tokens === 50, '剩余 token 正确');
ok(remaining(B, used50).toolCalls === 5, '剩余调用次数正确');
ok(remaining(B, { tokens: 200, costUnits: 0, toolCalls: 0, elapsedMs: 0 }).tokens === 0, '超额 usage 剩余钳制为 0');
ok(!isExhausted(B, used50), '未耗尽');
ok(isExhausted(B, { tokens: 100, costUnits: 0, toolCalls: 0, elapsedMs: 0 }), 'tokens 耗尽判定');
ok(isExhausted(B, { tokens: 0, costUnits: 0, toolCalls: 10, elapsedMs: 0 }), 'toolCalls 耗尽判定');
ok(Math.abs(usageRatio(B, used50) - 0.5) < 1e-9, 'usageRatio=0.5');

// 3. pre-flight 分级反应
console.log('— pre-flight 分级反应 —');
ok(preflight(B, U, R()).kind === 'allow', '正常调用 allow');
ok(preflight(B, U, R()).block === false, 'allow 不拦截');
const near: Usage = { tokens: 75, costUnits: 0, toolCalls: 0, elapsedMs: 0 };
ok(preflight(B, near, R(10, 0, 0, 0)).kind === 'degrade', '预测≥80% 触发 degrade');
ok(preflight(B, near, R(10, 0, 0, 0)).block === false, 'degrade 不拦截（软着陆）');
ok(preflight(B, U, R(101, 0, 0, 0)).kind === 'pause' && preflight(B, U, R(101, 0, 0, 0)).block === true, '超剩余 pause + block');
ok(preflight(B, U, { tokens: 100, costUnits: 100, toolCalls: 10, elapsedMs: 1000 }).kind === 'degrade', '恰好用满→degrade 软着陆(边界不硬拦)');
ok(preflight(B, { tokens: 100, costUnits: 0, toolCalls: 0, elapsedMs: 0 }, R()).kind === 'terminate', '已耗尽 terminate');
ok(preflight({ ...B, tokens: -1 }, U, R()).kind === 'terminate', '非法预算 fail-closed terminate');
ok(preflight(B, U, R()).reason.length > 0, '决策含 reason');

// 4. 记账不可回滚/不可超额
console.log('— 记账 consume —');
const c1 = consume(U, R(30, 20, 2, 200));
ok(!!c1 && c1.tokens === 30 && c1.toolCalls === 2, 'consume 累加正确');
ok(consume(c1!, R(10, 5, 1, 50))!.tokens === 40, '二次 consume 递增（不回滚）');
ok(consume(U, { ...R(), tokens: -1 }) === null, '非法 request 记账拒绝');
ok(consume({ ...U, tokens: NaN }, R()) === null, '非法 usage 记账拒绝');

// 5. 熔断
console.log('— 熔断 velocity/cooldown/loop —');
ok(velocityBreaker([1, 1, 1], 0.5, 100) === 'closed', '低消耗不跳闸');
ok(velocityBreaker([200, 300, 150, 250], 0.5, 100) === 'open', '高 velocity 跳闸');
ok(velocityBreaker([], 0.5, 100) === 'closed', '空样本闭合');
ok(velocityBreaker([NaN], 0.5, 100) === 'open', '非法样本 fail-closed open');
ok(coolDown('closed', 100, 0, 50, false) === 'closed', 'closed 态不变');
ok(coolDown('open', 30, 0, 50, true) === 'open', '冷却期内保持 open');
ok(coolDown('open', 60, 0, 50, true) === 'closed', '冷却后探针成功→闭合');
ok(coolDown('open', 60, 0, 50, false) === 'open', '冷却后探针失败→重开');
ok(loopDetector(['a', 'a', 'a']), '连续相同签名检出循环');
ok(!loopDetector(['a', 'b', 'a']), '不同签名不误报循环');
ok(!loopDetector(['a', 'a'], 3), '样本不足不误报');

// 6. 委托预算天花板（父 B={100,100,10,1000}，父已用 {40,60,3,400} → 剩余 {60,40,7,600}）
console.log('— 委托预算衰减 —');
const parentLeft: Usage = { tokens: 40, costUnits: 60, toolCalls: 3, elapsedMs: 400 };
const childOk = attenuateBudget(B, parentLeft, { tokens: 30, costUnits: 20, toolCalls: 2, wallClockMs: 300 });
ok(!!childOk && childOk.tokens === 30 && childOk.costUnits === 20, '合法子预算=请求值(≤父剩余)');
ok(childOk !== null && childOk.tokens <= 60, '子 token 不超过父剩余');
ok(attenuateBudget(B, parentLeft, { tokens: 61, costUnits: 1, toolCalls: 1, wallClockMs: 1 }) === null, '子 token 超父剩余(60)→拒绝');
ok(attenuateBudget(B, parentLeft, { tokens: 10, costUnits: 41, toolCalls: 1, wallClockMs: 1 }) === null, '子 cost 超父剩余(40)→拒绝');
ok(attenuateBudget(B, parentLeft, { tokens: 10, costUnits: 1, toolCalls: 8, wallClockMs: 1 }) === null, '子 toolCalls 超父剩余(7)→拒绝');
ok(attenuateBudget(B, parentLeft, { tokens: 10, costUnits: 1, toolCalls: 1, wallClockMs: 601 }) === null, '子 wallClock 超父剩余(600)→拒绝');
ok(attenuateBudget(B, parentLeft, { tokens: -1, costUnits: 1, toolCalls: 1, wallClockMs: 1 }) === null, '非法子预算→拒绝');
// 累积攻击：父已借出 30 后剩余收紧到 30，二次委托请求 40 应被拒
const parentAfter: Usage = { ...parentLeft, tokens: parentLeft.tokens + 30 };
ok(attenuateBudget(B, parentAfter, { tokens: 40, costUnits: 10, toolCalls: 1, wallClockMs: 100 }) === null, '父已借出后剩余收紧，二次委托受限');

console.log(`\n结果：${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
