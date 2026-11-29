// 督导写真裁决 B 侧 5 条 finding：逐条构造输入实测
import { canonicalPayload, isActive, verify, delegate, revoke, demoSignPort,
  type PermissionContract, type ResourceConstraint } from '/workspace/codelens-local-agent-workbench/server/candidates/a14-permission-contract.candidate.ts';
const hash={hash(s:string){let h=2166136261>>>0;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0}return h.toString(16).padStart(8,'0')}};
const sign=demoSignPort(hash,'k'); const NOW=1000000;
const rc=():ResourceConstraint=>({allowPaths:['repo.src.**'],denyPaths:[],allowHosts:[],denyHosts:[],allowCmds:[],denyCmds:[]});
const root=():PermissionContract=>({id:'root',capabilities:['fs.read','fs.write'],constraints:rc(),audience:'app',issuedAt:NOW-100,expiresAt:NOW+10000,onBehalfOf:'user:alice',depth:0,revokeVersion:0});
let pass=0,fail=0; const ok=(n:string,c:boolean)=>{if(c){pass++;console.log('  PASS '+n)}else{fail++;console.log('  FAIL '+n)}};

console.log('\n=== B 侧 finding 写真裁决 ===');
// F1 撤销后旧凭证仍有效
const orig=root(); const origSig=sign.sign(canonicalPayload(orig))!;
const rv=revoke(orig,sign)!;
const oldStillValid = verify(orig,origSig,sign) && isActive(orig,NOW);
console.log(`  [F1] 旧凭证验签=${verify(orig,origSig,sign)} isActive=${isActive(orig,NOW)} revokeVersion=${orig.revokeVersion}`);
ok('F1 确认:无共享状态则旧凭证存活(设计边界)', oldStillValid === true); // 实测确认现象，裁决见报告
// F2 payload 碰撞
const a={...root(),capabilities:['fs.read,a','b'] as any};
const b={...root(),capabilities:['fs.read','a,b'] as any};
const coll = canonicalPayload(a)===canonicalPayload(b);
console.log(`  [F2] payloadA=${canonicalPayload(a).slice(0,60)}`);
console.log(`  [F2] payloadB=${canonicalPayload(b).slice(0,60)}`);
ok('F2 驳回:逗号元素经encodeURIComponent不碰撞', coll===false);
// F3 撤销不传递
const spec={childId:'c',capabilities:['fs.read'],constraints:{},audience:'app'};
const child=delegate(orig,spec,sign,NOW)!;
const childAliveAfterRootRevoke = verify(child.contract,child.signature,sign) && isActive(child.contract,NOW);
console.log(`  [F3] 子验签=${verify(child.contract,child.signature,sign)} 子active=${isActive(child.contract,NOW)} (父revokeVersion=${rv.contract.revokeVersion})`);
ok('F3 确认:子契约独立,根撤销不级联(设计边界)', childAliveAfterRootRevoke===true);
// F4 父allowPaths=[]子收窄
const parentEmpty={...root(),constraints:{...rc(),allowPaths:[]}};
const d4=delegate(parentEmpty,{...spec,constraints:{allowPaths:['/safe']}},sign,NOW);
console.log(`  [F4] 子allowPaths=${JSON.stringify(d4?.contract.constraints.allowPaths)} (父为空)`);
ok('F4 fail-closed成立:父空allow则子也空(拒绝所有)', !!d4 && d4.contract.constraints.allowPaths.length===0);
// F5 depth 异常
const badParent={...root(),depth:-1};
const d5=delegate(badParent,spec,sign,NOW);
console.log(`  [F5] 父depth=-1 -> 子委托=${d5?d5.contract.depth:'null'}`);
const nanParent={...root(),depth:NaN};
const d5b=delegate(nanParent,spec,sign,NOW);
console.log(`  [F5] 父depth=NaN -> 子委托=${d5b?d5b.contract.depth:'null'}`);
ok('F5 真bug:异常depth被接受(应修)', d5!==null || d5b!==null); // 记录现象，稍后修
console.log(`\n=== 裁决探针：${pass} PASS / ${fail} FAIL ===`);
