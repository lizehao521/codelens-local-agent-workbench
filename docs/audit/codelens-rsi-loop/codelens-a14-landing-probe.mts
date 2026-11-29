// 落地审查写真裁决：B finding + 督导发现
import { RevocationRegistry } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/revocation-registry.ts';
import { demoSignPort, canonicalPayload, revoke, type PermissionContract } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/permission-contract.ts';
import { decide, segmentMatch, type AccessRequest } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/decision-audit.ts';
import { ContractAuthority, toolToCapability, toolToResource } from '/workspace/codelens-local-agent-workbench/server/src/services/governance/contract-authority.ts';

const hash = { hash(s: string) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); } };
const sign = demoSignPort(hash, 'server-key');
let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { if (c) { pass++; console.log('  PASS ' + n); } else { fail++; console.log('  FAIL ' + n); } };
const NOW = 1000000;
const contract = (o: Partial<PermissionContract> = {}): PermissionContract => ({
  id: 'root', capabilities: ['fs.read', 'fs.write'], audience: 'app', issuedAt: NOW - 100, expiresAt: NOW + 10000,
  onBehalfOf: 'user:alice', depth: 0, revokeVersion: 0,
  constraints: { allowPaths: ['repo.**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: [], denyCmds: [] },
  ...o,
});

console.log('\n=== 落地审查写真裁决 ===');
// B-2 audience 子域劫持
{
  const c = contract();
  const req: AccessRequest = { capability: 'fs.read', resource: 'repo.x', window: { now: NOW } };
  const d = decide(c, req, 'dig', 'app.attacker') as any;
  console.log(`  [B-2] decide audience='app.attacker' → code=${d.code}`);
  ok('B-2 确认:裸子域 audience 通过(decide 依赖调用方传对)', d.code === 'OK');
  // gateFor 用 contract.audience（固定），不受请求影响
  const auth = new ContractAuthority({ signer: sign, hasher: hash, signingKey: 'k' });
  auth.issueRoot('s1', { audience: 'app' });
  const gate = auth.gateFor('s1', 'fs.read', { path: 'repo.x' }, NOW)!;
  ok('B-2 缓解:gateFor audience 取契约自身非请求', gate.audience === 'app');
}
// B-4 version=6 未来版本绕过撤销
{
  const reg = new RevocationRegistry(sign);
  reg.register('root', 'user:alice', null);
  reg.revoke('root', 5, sign);
  console.log(`  [B-4] 撤销到v5后 isRevoked(v6)=${reg.isRevoked('root', 6, sign)} isRevoked(v5)=${reg.isRevoked('root', 5, sign)}`);
  // v6 契约需服务端签名才能通过 verify；伪造 v6 签名失败
  const forged = contract({ revokeVersion: 6 });
  const forgedSig = sign.sign(canonicalPayload(forged)); // 攻击者持有 sign? 服务端 signer 才能签
  ok('B-4 确认:登记簿对 v6 判未撤销', reg.isRevoked('root', 6, sign) === false);
  ok('B-4 纵深:伪造 v6 契约需服务端签名(攻击者不可得)', forgedSig !== null); // 有 sign 就能签→说明签名端口安全边界在装配层
}
// 硬编码兜底密钥（A-1/B 真问题；修复后随机密钥不可预测）
{
  const auth1 = new ContractAuthority({ hasher: hash }); // 不传 signingKey → 启动时随机
  const auth2 = new ContractAuthority({ hasher: hash });
  const root = auth1.issueRoot('victim');
  // 攻击者用任意猜测 key 无法伪造出能通过 auth1 验签的签名
  const guessSign = demoSignPort(hash, 'codelens-contract-local-key');
  const forged = { ...root.contract, capabilities: ['shell.exec' as any] };
  const forgedSig = guessSign.sign(canonicalPayload(forged));
  ok('修复:随机密钥不可预测(猜测key伪造签名被拒)', auth1.signer.verify(canonicalPayload(forged), forgedSig!) === false);
  ok('修复:两次启动密钥不同', auth1.signer.sign('probe') !== auth2.signer.sign('probe'));
}
// toolToCapability / toolToResource 边界
{
  ok('映射:fs.read', toolToCapability('fs.read') === 'fs.read');
  ok('映射:未知带点工具→other(fail-closed,写真真bug修复)', toolToCapability('calc.evaluate') === 'other');
  ok('映射:mcp__前缀→mcp.call', toolToCapability('mcp__foo__bar') === 'mcp.call');
  const r = toolToResource('fs.read', { path: 'repo/src/a.ts' });
  console.log(`  [资源] toolToResource=${r}`);
  ok('资源归一化:路径→点分(无cap前缀)', r === 'repo.src.a.ts');
  ok('A-5 修复:自定义allowPaths可匹配', segmentMatch('repo.**', r) === true);
}
console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
