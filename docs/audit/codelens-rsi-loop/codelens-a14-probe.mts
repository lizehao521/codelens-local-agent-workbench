// A-14 写真探针：对两个权限契约候选逐一实测，不采信自报。
import {
  KNOWN_CAPABILITIES, MAX_DELEGATION_DEPTH, demoSignPort, canonicalPayload,
  audienceWithin, isActive, verify, delegate, revoke, onBehalfOf,
  type PermissionContract, type DelegateSpec, type ResourceConstraint,
} from '/workspace/codelens-local-agent-workbench/server/candidates/a14-permission-contract.candidate.ts';
import {
  decide, isDecisionError, segmentMatch, appendEvidence, verifyChain, sha256Like,
  type AccessRequest, type EvidenceRecord,
} from '/workspace/codelens-local-agent-workbench/server/candidates/a14-decision-audit.candidate.ts';

let pass = 0, fail = 0;
function ok(name: string, cond: boolean) { if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name}`); } }

const hash = { hash(s: string) { let h = 2166136261 >>> 0; for (let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;} return h.toString(16).padStart(8,'0'); } };
const sign = demoSignPort(hash, 'server-secret-outside-agent-root');
const NOW = 1_000_000;
const rc = (): ResourceConstraint => ({
  allowPaths: ['repo.src.**', 'repo.docs.**'], denyPaths: ['repo.src.secrets'],
  allowHosts: ['api.example.com'], denyHosts: ['*.internal'],
  allowCmds: ['git.status', 'git.log'], denyCmds: ['git.push'],
});
function root(): { contract: PermissionContract; signature: string } {
  const c: PermissionContract = {
    id: 'root', capabilities: ['fs.read','fs.write','shell.exec','mcp.call'],
    constraints: rc(), audience: 'app', issuedAt: NOW - 100, expiresAt: NOW + 10000,
    onBehalfOf: 'user:alice', depth: 0, revokeVersion: 0,
  };
  return { contract: c, signature: sign.sign(canonicalPayload(c))! };
}

console.log('\n=== A 侧：契约内核 + 委托链 ===');
{
  const { contract, signature } = root();
  ok('A1 根契约验签通过', verify(contract, signature, sign));
  ok('A2 篡改载荷验签失败(字段顺序加固)', verify({...contract, audience:'evil'}, signature, sign) === false);
  ok('A3 有效期内 active', isActive(contract, NOW));
  ok('A4 过期拒绝 temporal', isActive(contract, NOW + 20000) === false);
  ok('A5 未签发拒绝', isActive(contract, NOW - 200) === false);
  ok('A6 未知能力 fail-closed', isActive({...contract, capabilities:['sudo' as any]}, NOW) === false);
  ok('A6b 异常depth拒绝(B对抗F5)', isActive({...contract, depth:-1}, NOW)===false && isActive({...contract, depth:NaN}, NOW)===false);
  ok('A6c 异常depth父不可委托', delegate({...contract, depth:-1}, {childId:'x',capabilities:['fs.read'],constraints:{},audience:'app'}, sign, NOW)===null);

  // 合法委托
  const spec: DelegateSpec = {
    childId: 'child1', capabilities: ['fs.read'],
    constraints: { denyPaths: ['repo.docs.draft'] }, audience: 'app.tool',
    expiresAt: NOW + 5000,
  };
  const d = delegate(contract, spec, sign, NOW);
  ok('A7 合法委托成功', !!d);
  if (d) {
    ok('A8 子能力⊆父', d.contract.capabilities.every(c => contract.capabilities.includes(c)));
    ok('A9 deny 只增不减', d.contract.constraints.denyPaths.includes('repo.src.secrets') && d.contract.constraints.denyPaths.includes('repo.docs.draft'));
    ok('A10 audience 收窄', d.contract.audience === 'app.tool');
    ok('A11 深度+1', d.contract.depth === 1);
    ok('A12 原始用户不变', onBehalfOf(d.contract) === 'user:alice');
    ok('A13 子契约验签', verify(d.contract, d.signature, sign));
    ok('A14 委托过期不晚于父', d.contract.expiresAt <= contract.expiresAt);
  }
  // 越权攻击
  ok('A15 能力放大被拒', delegate(contract, {...spec, capabilities:['agent.spawn']}, sign, NOW) === null);
  ok('A16 audience 放宽被拒', delegate(contract, {...spec, audience:'other'}, sign, NOW) === null);
  ok('A17 裸前缀 audience 被拒', delegate(contract, {...spec, audience:'application'}, sign, NOW) === null);
  ok('A18 未知能力被拒', delegate(contract, {...spec, capabilities:['sudo' as any]}, sign, NOW) === null);
  ok('A19 删除 deny 被拒(allow 放大)', delegate(contract, {...spec, constraints:{allowPaths:['repo.src.**','etc.**']}}, sign, NOW) === null);
  // 跳数上限
  let cur = { contract, signature };
  for (let i=0;i<MAX_DELEGATION_DEPTH;i++) {
    const n = delegate(cur.contract, {...spec, childId:`c${i}`, audience:'app'}, sign, NOW);
    if (!n) break;
    cur = n;
  }
  ok('A20 跳数上限内可达深度5', cur.contract.depth === MAX_DELEGATION_DEPTH);
  ok('A21 超过跳数上限被拒', delegate(cur.contract, {...spec, childId:'overflow', audience:'app'}, sign, NOW) === null);
  // audience 边界
  ok('A22 audience 分段子域', audienceWithin('app.tool', 'app') && !audienceWithin('application.tool', 'app'));
  ok('A23 audience 完全相等', audienceWithin('app', 'app'));
  // 撤销不可回滚
  const rv = revoke(contract, sign)!;
  ok('A24 撤销版本号递增', rv.contract.revokeVersion === 1);
  ok('A25 撤销后 isActive=false', isActive(rv.contract, NOW) === false);
  ok('A26 旧签名验新契约失败(浅拷贝不同步被堵)', verify(rv.contract, signature, sign) === false);
  ok('A27 撤销后签名有效', verify(rv.contract, rv.signature, sign));
}

console.log('\n=== B 侧：决策点 + 审计链 ===');
{
  const { contract } = root();
  const digest = hash.hash(canonicalPayload(contract));
  const req = (cap: any, resource: string, now = NOW): AccessRequest => ({ capability: cap, resource, window: { now }, justification: {} });

  // 匹配
  ok('B1 段级通配命中', segmentMatch('repo.src.**', 'repo.src.index'));
  ok('B2 裸前缀不误命中', segmentMatch('read', 'read.secret') === false);
  ok('B3 段数不同不匹配', segmentMatch('repo.src', 'repo.src.a') === false);
  ok('B3b 中间**不放行(A对抗真bug)', segmentMatch('a.**.b', 'a.x.y') === false);
  ok('B3c 空模式不放行', segmentMatch('', '') === false && segmentMatch('', 'x') === false);

  // 决策
  const allow = decide(contract, req('fs.read', 'repo.src.index'), digest, 'app') as any;
  ok('B4 allow 决策', !isDecisionError(allow) && allow.code === 'OK');
  ok('B4b kind 字段必填(A对抗P0)', allow.kind === 'allow');
  ok('B4c deny 决策 kind=deny', (decide(contract, req('fs.read','repo.src.secrets'), digest, 'app') as any).kind === 'deny');
  ok('B4d ask 决策 kind=ask', (decide(contract, req('shell.exec','repo.src.index'), digest, 'app') as any).kind === 'ask');
  const deny = decide(contract, req('fs.read', 'repo.src.secrets'), digest, 'app') as any;
  ok('B5 deny 覆盖 allow', !isDecisionError(deny) && deny.code === 'DENIED_BY_RULE' && deny.reason === 'deny-overrides-allow');
  const unknown = decide(contract, req('sudo' as any, 'x'), digest, 'app') as any;
  ok('B6 未知能力 fail-closed', isDecisionError(unknown) && unknown.code === 'UNKNOWN_CAPABILITY');
  const expired = decide(contract, req('fs.read', 'repo.src.index', NOW+20000), digest, 'app') as any;
  ok('B7 过期拒绝', isDecisionError(expired) && expired.code === 'EXPIRED');
  const aud = decide(contract, req('fs.read', 'repo.src.index'), digest, 'other') as any;
  ok('B8 audience 不符拒绝', isDecisionError(aud) && aud.code === 'AUDIENCE_MISMATCH');
  const ask = decide(contract, req('shell.exec', 'repo.src.index'), digest, 'app') as any;
  ok('B9 高危 ask', !isDecisionError(ask) && ask.code === 'ASK_REQUIRED');
  const noAllow = decide(contract, req('fs.read', 'etc.passwd'), digest, 'app') as any;
  ok('B10 默认拒绝', !isDecisionError(noAllow) && noAllow.reason === 'deny-by-default');
  ok('B11 继承原始用户入决策', (allow as any).onBehalfOf === 'user:alice');
  ok('B12 结构化拒绝不可重试', (unknown as any).retryable === false);

  // 审计链
  const h = sha256Like();
  let chain: EvidenceRecord[] = [];
  chain.push(appendEvidence(null, allow as any, NOW, h));
  chain.push(appendEvidence(chain[0], deny as any, NOW+1, h));
  chain.push(appendEvidence(chain[1], ask as any, NOW+2, h));
  ok('B13 链 seq 连续', chain[2].seq === 2);
  ok('B14 有效链通过', verifyChain(chain, digest, h));
  // 篡改
  const tampered = chain.map(e => ({...e}));
  tampered[1].decision = {...tampered[1].decision, reason: 'faked'} as any;
  ok('B15 篡改决策被检测', verifyChain(tampered, digest, h) === false);
  // 历史契约替换（B 自评弱点3）
  ok('B16 契约摘要不符被检测', verifyChain(chain, hash.hash('other-contract'), h) === false);
  // 断链
  const broken = chain.map(e => ({...e}));
  broken[2].prevHash = 'deadbeef';
  ok('B17 断链被检测', verifyChain(broken, digest, h) === false);
}

console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
if (fail > 0) process.exit(1);
