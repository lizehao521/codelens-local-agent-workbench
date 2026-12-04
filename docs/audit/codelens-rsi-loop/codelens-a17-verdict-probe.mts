import { shouldRetryTruncated, persistContinuation } from '/workspace/codelens-local-agent-workbench/server/src/services/agent/output-continuation.ts';
import { velocityBreaker, usageRatio, preflight } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/budget-guard.ts';

const mkTurn = (o: any) => ({ text: o.text ?? '', reasoning: o.reasoning ?? '', toolCalls: o.toolCalls ?? [], finishReason: o.finishReason ?? 'length', usage: { promptTokens: 100, completionTokens: 5000 }, warnings: [] }) as any;
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name); } };

// === A-F2/B-F2：正文为空 + 高 reasoning 的 length 截断是否触发续写 ===
const emptyTurn = mkTurn({ text: '', reasoning: 'x'.repeat(4000) });
ok('[A-F2/B-F2] 空正文+length+无工具 => shouldRetryTruncated=true（误触发，写真确认）', shouldRetryTruncated(emptyTurn, 0, 3) === true);

// 实跑 persistContinuation：空正文落盘会怎样
const rows: any[] = []; const stages: any[] = [];
persistContinuation({
  messages: { insert: (i: any) => { rows.push(i); return {}; } } as any,
  sse: { emitStage: (s: string, d: string) => stages.push([s, d]) } as any,
  sessionId: 's1', turn: emptyTurn, next: 16384, retryCount: 1, maxRetries: 3,
  estimateTokens: (t: string, r: string) => t.length + r.length,
} as any);
ok('[A-F2] 空正文被落盘为 assistant(content="")（半截锚点为空，续写无锚）', rows[0]?.role === 'assistant' && rows[0]?.content === '');
ok('[A-F3] reasoningContent 原样写回落盘（重发膨胀/端点兼容风险）', typeof rows[0]?.reasoningContent === 'string' && rows[0].reasoningContent.length > 3000);

// === A-F1/B-F1：finish_reason 缺省 stop 的后果（静态：shouldRetryTruncated 只认 length）===
const stopTurn = mkTurn({ finishReason: 'stop', text: '半截' });
ok('[A-F1/B-F1] finishReason=stop（含缺省伪装）=> 不重试，半截正文当完整（写真确认语义）', shouldRetryTruncated(stopTurn, 0, 3) === false);

// === A-F4/B-F5：velocityBreaker 对高消耗样本的实际行为 ===
const hotSamples = [6000, 7000, 8000, 6500]; // 推理模型每个样本都高消耗
ok('[A-F4] 全高消耗样本 + 阈值0.5 => open（健康推理流量被熔断，写真确认）', velocityBreaker(hotSamples, 0.5, 3000) === 'open');
ok('[A-F4] 归一后（highVelocity=12000）=> closed（说明是调用方阈值职责，非内核）', velocityBreaker(hotSamples, 0.5, 12000) === 'closed');
ok('[内核] NaN 样本 fail-closed => open', velocityBreaker([100, NaN, 200], 0.5, 3000) === 'open');

// === A-F5/B-F5：usageRatio 含 tokens/elapsedMs 维度 ===
const b = { tokens: 10000, costUnits: 100, toolCalls: 20, wallClockMs: 60000 } as any;
const u = { tokens: 9000, costUnits: 10, toolCalls: 1, elapsedMs: 55000 } as any;
ok('[A-F5/B-F5] usageRatio 取最大维度（tokens 0.9 / elapsed 0.916）=> 0.9167', Math.abs(usageRatio(b, u) - 0.91666) < 0.001);

console.log(`\nVERDICT: ${pass} PASS / ${fail} FAIL`);
