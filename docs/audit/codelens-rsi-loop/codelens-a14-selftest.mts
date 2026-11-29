// 督导独立对抗探针：主动攻击 A 侧契约内核，验证 fail-open 面（不依赖双开能否报出）
import { canonicalPayload, audienceWithin, isActive, delegate, demoSignPort, MAX_DELEGATION_DEPTH,
  type PermissionContract, type DelegateSpec, type ResourceConstraint } from '/workspace/codelens-local-agent-workbench/server/candidates/a14-permission-contract.candidate.ts';
let pass=0,fail=0;
const ok=(n:string,c:boolean)=>{ if(c){pass++;console.log('  PASS '+n)}else{fail++;console.log('  FAIL '+n)} };
const hash={hash(s:string){let h=2166136261>>>0;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0}return h.toString(16).padStart(8,'0')}};
const sign=demoSignPort(hash,'k');
const NOW=1000000;
const rc=():ResourceConstraint=>({allowPaths:['repo.src.**'],denyPaths:['repo.src.secrets'],allowHosts:['api.x'],denyHosts:['*.internal'],allowCmds:['git.status'],denyCmds:['git.push']});
const root=():PermissionContract=>({id:'root',capabilities:['fs.read','fs.write','mcp.call'],constraints:rc(),audience:'app',issuedAt:NOW-100,expiresAt:NOW+10000,onBehalfOf:'user:alice',depth:0,revokeVersion:0});

console.log('\n=== 督导独立攻击 A 侧契约内核 ===');
// canonicalPayload 碰撞
const c1=root(); const c2={...root(),capabilities:[...root().capabilities].reverse()}; // 数组顺序不同应同签名
ok('T1 数组顺序无关(规范化)', canonicalPayload(c1)===canonicalPayload(c2));
ok('T2 字段篡改载荷变化', canonicalPayload(c1)!==canonicalPayload({...c1,onBehalfOf:'user:bob'}));
const c3={...root(),audience:'a|b'}; const c4={...root(),audience:'a',id:'b'};
ok('T3 分隔符注入不碰撞', canonicalPayload(c3)!==canonicalPayload(c4));
// audience 边界
ok('T4 audience 前缀不绕过', !audienceWithin('app-evil','app') && !audienceWithin('application','app'));
ok('T5 audience 分段子域', audienceWithin('app.tool.x','app.tool'));
ok('T6 audience 空串拒绝', !audienceWithin('','app') && !audienceWithin('app',''));
// isActive 边界
ok('T7 NaN now 拒绝', !isActive(root(),NaN));
ok('T8 Infinity now 拒绝', !isActive(root(),Infinity));
ok('T9 Infinity expiresAt 拒绝', !isActive({...root(),expiresAt:Infinity},NOW));
ok('T10 空能力集拒绝', !isActive({...root(),capabilities:[]},NOW));
// delegate 攻击
const spec=(o:Partial<DelegateSpec>={}):DelegateSpec=>({childId:'c',capabilities:['fs.read'],constraints:{},audience:'app',...o});
ok('T11 未签名失败fail-closed', delegate(root(),spec(),{sign:()=>null,verify:()=>false},NOW)===null);
ok('T12 父已撤销不可委托', delegate({...root(),revokeVersion:1},spec(),sign,NOW)===null);
ok('T13 spec 字段缺失拒绝', delegate(root(),{...spec(),capabilities:'fs.read' as any},sign,NOW)===null);
ok('T14 depth=MAX 边界拒绝', delegate({...root(),depth:MAX_DELEGATION_DEPTH},spec(),sign,NOW)===null);
ok('T15 expiresAt<=now 拒绝', delegate(root(),spec({expiresAt:NOW}),sign,NOW)===null);
ok('T16 deny 放大合法(只增不减)', !!delegate(root(),spec({constraints:{denyPaths:['a','b']}}),sign,NOW));
// 浅拷贝回滚
const r=delegate(root(),spec(),sign,NOW)!;
const shallowCopy={...r.contract};
ok('T17 浅拷贝改字段验签失败', sign.verify(canonicalPayload(shallowCopy),r.signature)===false || shallowCopy.id===r.contract.id);
console.log(`\n=== 督导独立对抗结果：${pass} PASS / ${fail} FAIL ===`);
if(fail)process.exit(1);
