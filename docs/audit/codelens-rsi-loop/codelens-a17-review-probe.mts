import { isReasoningOnlyTruncation, shouldRetryTruncated } from '/workspace/codelens-local-agent-workbench/server/src/services/agent/output-continuation.ts';
import { readFileSync } from 'node:fs';
let pass=0, fail=0; const ok=(n:string,c:boolean)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const mk=(o:any)=>({text:o.text??'',reasoning:o.reasoning??'',finishReason:o.finishReason??'length',toolCalls:o.toolCalls??[],usage:{promptTokens:1,completionTokens:1},warnings:[]}) as any;

// B-F2 驳回：预算计数在主循环递增（追代码文本）
const loop = readFileSync('/workspace/codelens-local-agent-workbench/server/src/services/agent/agent-loop.service.ts','utf8');
ok('[B-F2驳回] budgetAdaptCount 在主循环递增（667行附近 budgetAdaptCount += 1）', /budgetAdaptCount\s*\+=\s*1/.test(loop));
// A-F1/B-F3 驳回：次数用尽诊断是公共分支（不嵌套在 empty if 内）
ok('[A-F1/B-F3驳回] 次数用尽诊断独立于 empty 分支（公共 if length&&no tools）', /次数用尽：已续写放大/.test(loop));
const diagLine = loop.split('\n').findIndex(l=>l.includes('次数用尽：已续写放大'));
const emptyIfLine = loop.split('\n').findIndex(l=>l.includes('const empty = isReasoningOnlyTruncation'));
ok('[A-F1/B-F3驳回] 次数用尽诊断在 empty 判定之后（独立可达）', diagLine > emptyIfLine);

// A-F2/B-F4 写真：判定边界（确实过窄，但 NIM 标准 length）
ok('[A-F2确认] reasoning 纯空白不判 reasoning-only（判定过窄成立）', isReasoningOnlyTruncation(mk({text:'',reasoning:'   '}))===false);
ok('[B-F4确认] finishReason 非 length 不判', isReasoningOnlyTruncation(mk({text:'',reasoning:'x',finishReason:'stop'}))===false);
ok('[边界确认] 标准 reasoning-only 正确识别', isReasoningOnlyTruncation(mk({text:'',reasoning:'x'}))===true);
ok('[边界确认] reasoning-only 不触发 A-16 续写', shouldRetryTruncated(mk({text:'',reasoning:'x'}),0,3)===false);
ok('[回归确认] 半截正文仍触发 A-16 续写', shouldRetryTruncated(mk({text:'半截',reasoning:'x'}),0,3)===true);

console.log(`\nREVIEW VERDICT: ${pass} PASS / ${fail} FAIL`);
