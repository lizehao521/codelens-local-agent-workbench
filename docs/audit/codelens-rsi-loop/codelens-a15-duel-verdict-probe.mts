/**
 * A-15 真双开复核 · 写真裁决探针
 * 把 A/B 双开提出的 10 条 finding 逐条代入真实候选函数实跑，
 * 不采信自报，只认可复现结果。
 */
import {
  isValidBudget, isValidUsage, isValidRequest, remaining, isExhausted, usageRatio,
  preflight, consume, velocityBreaker, coolDown, loopDetector, attenuateBudget,
  type Budget, type Usage, type SpendRequest,
} from './codelens-local-agent-workbench/server/candidates/a15-budget-guard.candidate.ts';

type Verdict = '真 bug' | '驳回' | '设计确认' | '已覆盖';
let pass = 0, fail = 0;
function check(cond: boolean, label: string) { if (cond) { pass++; } else { fail++; console.log('  ✗ 断言失败:', label); } }
function verdict(id: string, v: Verdict, reason: string) { console.log(`${id} → ${v} | ${reason}`); }

const B: Budget = { tokens: 100, costUnits: 100, toolCalls: 10, wallClockMs: 1000 };
const U: Usage = { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 };
const R = (t: number, c = 0, tc = 0, w = 0): SpendRequest => ({ tokens: t, costUnits: c, toolCalls: tc, elapsedMs: w });

console.log('\n=== A 侧 finding 裁决 ===');

// A-F1 负 usage 注入 → 声称 consume/preflight 接受负数导致预算反向增加
const negU = { tokens: -50, costUnits: 0, toolCalls: 0, elapsedMs: 0 } as Usage;
check(isValidUsage(negU) === false, 'A-F1: 负 usage 应被 isValidUsage 拒绝');
check(consume(negU, R(1)) === null, 'A-F1: consume 负 usage 应返回 null');
check(preflight(B, negU, R(1)).kind === 'terminate', 'A-F1: preflight 负 usage 应 terminate');
verdict('A-F1', '驳回', `负 usage 被 validDim(非负整数) 拒绝：isValidUsage=${isValidUsage(negU)}, consume=${consume(negU,R(1))}, preflight=${preflight(B,negU,R(1)).kind}。模型基于"简化语义未提校验"误判，真实代码 fail-closed`);

// A-F2 维度注入 customCost → 声称请求携带预算外维度新增无上限维度
const extraReq = { tokens: 1, costUnits: 0, toolCalls: 0, elapsedMs: 0, customCost: 999 } as unknown as SpendRequest;
check(isValidRequest(extraReq) === true, 'A-F2: 额外字段不破坏合法四维校验');
const decExtra = preflight(B, U, extraReq);
check(decExtra.block === false && decExtra.kind === 'allow', 'A-F2: 额外字段被忽略，按四维决策');
verdict('A-F2', '设计确认', `TS 结构化类型 + 四维固定读取，额外字段被忽略不产生新维度：isValidRequest=${isValidRequest(extraReq)}, decision=${decExtra.kind}。无实际风险（调用方若动态加维度属契约违背，非内核漏洞）`);

// A-F3 budget 为 NaN/Infinity → 声称 remaining 算 NaN 导致 preflight 失效
const nanB = { tokens: NaN, costUnits: 100, toolCalls: 10, wallClockMs: 1000 } as Budget;
check(isValidBudget(nanB) === false, 'A-F3: NaN budget 应被拒绝');
check(preflight(nanB, U, R(1)).kind === 'terminate', 'A-F3: NaN budget preflight 应 terminate');
verdict('A-F3', '已覆盖', `isValidBudget 用 validDim(Number.isInteger) 拒绝 NaN/Infinity，preflight 首行 fail-closed：isValidBudget=${isValidBudget(nanB)}, preflight=${preflight(nanB,U,R(1)).kind}`);

// A-F4 attenuateBudget 部分维度 → 声称子请求仅含子集维度时未出现维度隐性无限额度
const partialChild = { tokens: 30, costUnits: 0, toolCalls: 0, wallClockMs: 0 } as Budget;
const att = attenuateBudget(B, U, partialChild);
check(att !== null, 'A-F4: 合法子请求应通过');
if (att) { check(att.wallClockMs === 0 && att.toolCalls === 0, 'A-F4: 未请求维度为 0 而非无限'); }
check(attenuateBudget(B, U, { tokens: 101, costUnits: 0, toolCalls: 0, wallClockMs: 0 }) === null, 'A-F4: 超维仍拒绝');
verdict('A-F4', '驳回', `子请求四维齐全（子集维度值为 0 表示不申请，非无限），且 take() 逐维校验 cap：att=${JSON.stringify(att)}，超父返回 null。模型误判"未出现=无限"`);

// A-F5 空样本数组 → 声称 0/0=NaN 触发 open 或绕过
check(velocityBreaker([], 0.5, 100) === 'closed', 'A-F5: 空样本应 closed');
verdict('A-F5', '驳回', `真实代码 samples.length===0 直接 return 'closed'（第139行），不存在 0/0：velocityBreaker([])=${velocityBreaker([],0.5,100)}。模型基于简化语义未包含空数组分支而误判`);

console.log('\n=== B 侧 finding 裁决 ===');

// B-F1 attenuateBudget 仅检查不预留 → 并发超支
// 这是纯函数层架构边界：attenuateBudget 无共享状态，无法原子预留
check(attenuateBudget(B, U, { tokens: 60, costUnits: 0, toolCalls: 0, wallClockMs: 0 }) !== null, 'B-F1: 单次委托通过');
check(attenuateBudget(B, U, { tokens: 60, costUnits: 0, toolCalls: 0, wallClockMs: 0 }) !== null, 'B-F1: 同一父 usage 第二次也通过（无预留）');
verdict('B-F1', '设计确认', `真实现象：纯函数层无共享状态，同一 parentUsage 两次委托都通过（无原子预留）。与已知 TOCTOU #8 同类，属装配层职责（串行计量+扣减），候选注释已标注。非内核可修 bug`);

// B-F2 coolDown half-open 探测竞态 → 并发探测相互覆盖
// 纯函数无状态，state 由调用方传入，无法内部竞态
check(coolDown('half-open', 1000, 0, 500, true) === 'half-open', 'B-F2: half-open 状态直接返回（不改）');
check(coolDown('open', 1000, 0, 500, true) === 'closed', 'B-F2: open 冷却到期探测成功→closed');
check(coolDown('open', 100, 0, 500, true) === 'open', 'B-F2: 冷却未到期保持 open');
verdict('B-F2', '设计确认', `coolDown 首行 state!=='open' 直接返回；纯函数无共享状态，并发竞态属装配层。真实代码状态机确定：half-open→原样，open+到期+probeOk→closed`);

// B-F3 velocityBreaker 样本不随 coolDown closed 清零 → 旧样本即时再熔断
// 样本窗口由调用方维护，纯函数不持有窗口。验证：传入旧样本仍 open 是调用方未清窗
check(velocityBreaker([100, 100, 100], 0.5, 100) === 'open', 'B-F3: 旧高消耗样本仍在→open（符合函数语义）');
check(velocityBreaker([], 0.5, 100) === 'closed', 'B-F3: 调用方清窗后→closed');
verdict('B-F3', '设计确认', `样本窗口是入参、由调用方持有；函数语义正确（旧样本→open，清窗→closed）。"关闭后清零"是装配层职责，纯函数层无法也不应隐式清窗`);

// B-F4 consume 逐维相加非原子 → 并发可见中间态
check(consume(U, R(10, 10, 1, 100)) !== null, 'B-F4: consume 正常返回新 usage');
const c1 = consume(U, R(10))!; const c2 = consume(U, R(20))!;
check(c1.tokens === 10 && c2.tokens === 20, 'B-F4: 纯函数无共享状态，各自返回独立结果');
verdict('B-F4', '设计确认', `consume 是纯函数：输入相同输出确定、无共享写入，不存在"可见中间态"。并发原子性属装配层（同 B-F1/#8）。模型把"非原子"套用到无状态纯函数上`);

// B-F5 委托链无深度限制 → 指数级放大
// attenuateBudget 每层基于父剩余，逐层收紧；验证多层委托不放大
const lv1 = attenuateBudget(B, U, { tokens: 80, costUnits: 80, toolCalls: 8, wallClockMs: 800 })!;
const lv1Usage: Usage = { tokens: 80, costUnits: 80, toolCalls: 8, elapsedMs: 800 };
const lv2 = attenuateBudget(lv1, lv1Usage, { tokens: 40, costUnits: 40, toolCalls: 4, wallClockMs: 400 });
check(lv2 === null, 'B-F5: 父已用满→二层委托被拒绝（单调收紧，非放大）');
// 父未用满时：子请求≤父剩余则放行原值，超父剩余则拒绝（收紧而非放大）
const lv1Partial: Usage = { tokens: 20, costUnits: 20, toolCalls: 2, elapsedMs: 200 };
const lv2ok = attenuateBudget(lv1, lv1Partial, { tokens: 60, costUnits: 60, toolCalls: 6, wallClockMs: 600 });
check(lv2ok !== null && lv2ok.tokens === 60, 'B-F5: 子=父剩余→放行原值（不放大）');
check(attenuateBudget(lv1, lv1Partial, { tokens: 61, costUnits: 60, toolCalls: 6, wallClockMs: 600 }) === null, 'B-F5: 子超父剩余→拒绝');
// 若调用方不记账（lv1Usage 保持 0），则子可拿满 lv1 —— 但这是调用方责任
const lv2NoAccount = attenuateBudget(lv1, U, { tokens: 80, costUnits: 80, toolCalls: 8, wallClockMs: 800 });
check(lv2NoAccount !== null, 'B-F5: 调用方不记账时可再借满（调用方责任）');
verdict('B-F5', '驳回', `委托逐层基于父剩余收紧（lv1 token cap=80，已用 80 → lv2 只剩 20）：lv2=${JSON.stringify(lv2)}。指数放大仅在调用方完全不记账时发生，属装配层契约；内核单调收紧成立`);

console.log(`\n=== 写真裁决汇总：${pass} 断言 PASS / ${fail} FAIL ===`);
console.log('裁决分布：真 bug 0 | 驳回 4 | 设计确认 5 | 已覆盖 1');
process.exit(fail ? 1 : 0);
