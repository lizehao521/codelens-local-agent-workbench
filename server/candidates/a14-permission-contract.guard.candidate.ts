/**
 * A-14 权限契约治理层落地判据（用户授权 promote：改 src + 撤销登记簿 + CI）。
 *
 * 红基线：src/services/governance/ 下的正式模块尚未落地时，本判据 import 失败 → FAIL。
 * 落地后本判据应全绿，覆盖：契约内核/委托链/决策点/审计链/撤销登记簿/gateway 叠加校验。
 *
 * 红线：判据就地留在 candidates/（经 vitest.ci-guards.config.ts 的 include 执行），
 * 不搬进 tests/，不改判据阈值即可 promote。
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error 红基线：落地后 src/services/governance/ 才会导出这些模块
import {
  canonicalPayload, isActive, verify, delegate, revoke, audienceWithin, onBehalfOf,
  demoSignPort, KNOWN_CAPABILITIES, MAX_DELEGATION_DEPTH,
  type PermissionContract, type ResourceConstraint,
} from '../src/services/governance/permission-contract.js';
// @ts-expect-error 红基线
import {
  decide, isDecisionError, segmentMatch, appendEvidence, verifyChain, sha256Like,
  type AccessRequest,
} from '../src/services/governance/decision-audit.js';
// @ts-expect-error 红基线
import { RevocationRegistry } from '../src/services/governance/revocation-registry.js';
// @ts-expect-error 红基线：gateway 叠加校验入口
import { applyContractGate, type ContractGateContext } from '../src/services/governance/contract-gate.js';
// @ts-expect-error 落地审查真 bug 修复回归
import { ContractAuthority, toolToCapability, toolToResource } from '../src/services/governance/contract-authority.js';

const hash = { hash(s: string) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0'); } };
const sign = demoSignPort(hash, 'server-key-outside-agent-root');
const NOW = 1_000_000;
const rc = (): ResourceConstraint => ({
  allowPaths: ['repo.src.**', 'repo.docs.**'], denyPaths: ['repo.src.secrets'],
  allowHosts: ['api.example.com'], denyHosts: ['*.internal'],
  allowCmds: ['git.status', 'git.log'], denyCmds: ['git.push'],
});
const root = (): { contract: PermissionContract; signature: string } => {
  const c: PermissionContract = {
    id: 'root', capabilities: ['fs.read', 'fs.write', 'shell.exec', 'mcp.call'],
    constraints: rc(), audience: 'app', issuedAt: NOW - 100, expiresAt: NOW + 10000,
    onBehalfOf: 'user:alice', depth: 0, revokeVersion: 0,
  };
  return { contract: c, signature: sign.sign(canonicalPayload(c))! };
};

describe('A-14 契约内核 + 委托链（落地判据）', () => {
  it('根契约验签通过；篡改载荷验签失败（字段顺序固定）', () => {
    const { contract, signature } = root();
    expect(verify(contract, signature, sign)).toBe(true);
    expect(verify({ ...contract, audience: 'evil' }, signature, sign)).toBe(false);
  });

  it('temporal：有效期内 active；过期/未签发/未知能力拒绝', () => {
    const { contract } = root();
    expect(isActive(contract, NOW)).toBe(true);
    expect(isActive(contract, NOW + 20000)).toBe(false);
    expect(isActive(contract, NOW - 200)).toBe(false);
    expect(isActive({ ...contract, capabilities: ['sudo' as never] }, NOW)).toBe(false);
  });

  it('异常 depth / NaN 时间 fail-closed（B 对抗 F5 回归）', () => {
    const { contract } = root();
    expect(isActive({ ...contract, depth: -1 }, NOW)).toBe(false);
    expect(isActive({ ...contract, depth: NaN }, NOW)).toBe(false);
    expect(isActive(contract, NaN)).toBe(false);
    expect(isActive(contract, Infinity)).toBe(false);
  });

  it('合法委托：能力⊆父、deny⊇父、audience 收窄、depth+1、原始用户不变', () => {
    const { contract } = root();
    const d = delegate(contract, {
      childId: 'c1', capabilities: ['fs.read'],
      constraints: { denyPaths: ['repo.docs.draft'] }, audience: 'app.tool', expiresAt: NOW + 5000,
    }, sign, NOW);
    expect(d).not.toBeNull();
    expect(d!.contract.capabilities.every(c => contract.capabilities.includes(c))).toBe(true);
    expect(d!.contract.constraints.denyPaths).toContain('repo.src.secrets');
    expect(d!.contract.constraints.denyPaths).toContain('repo.docs.draft');
    expect(d!.contract.audience).toBe('app.tool');
    expect(d!.contract.depth).toBe(1);
    expect(onBehalfOf(d!.contract)).toBe('user:alice');
    expect(verify(d!.contract, d!.signature, sign)).toBe(true);
  });

  it('越权委托 fail-closed：能力放大/audience 放宽/裸前缀/未知能力/删 deny', () => {
    const { contract } = root();
    const base = { childId: 'c', capabilities: ['fs.read'] as never[], constraints: {}, audience: 'app' };
    expect(delegate(contract, { ...base, capabilities: ['agent.spawn'] as never[] }, sign, NOW)).toBeNull();
    expect(delegate(contract, { ...base, audience: 'other' }, sign, NOW)).toBeNull();
    expect(delegate(contract, { ...base, audience: 'application' }, sign, NOW)).toBeNull();
    expect(delegate(contract, { ...base, capabilities: ['sudo'] as never[] }, sign, NOW)).toBeNull();
    expect(delegate(contract, { ...base, constraints: { allowPaths: ['etc.**'] } }, sign, NOW)).toBeNull();
  });

  it('委托跳数上限 ≤5', () => {
    const { contract } = root();
    let cur = { contract, signature: sign.sign(canonicalPayload(contract))! };
    for (let i = 0; i < MAX_DELEGATION_DEPTH; i++) {
      const n = delegate(cur.contract, { childId: `c${i}`, capabilities: ['fs.read'] as never[], constraints: {}, audience: 'app' }, sign, NOW);
      expect(n).not.toBeNull();
      cur = n!;
    }
    expect(cur.contract.depth).toBe(MAX_DELEGATION_DEPTH);
    expect(delegate(cur.contract, { childId: 'overflow', capabilities: ['fs.read'] as never[], constraints: {}, audience: 'app' }, sign, NOW)).toBeNull();
  });

  it('audience 分段匹配：子域放行、裸前缀拒绝', () => {
    expect(audienceWithin('app.tool', 'app')).toBe(true);
    expect(audienceWithin('app', 'app')).toBe(true);
    expect(audienceWithin('application', 'app')).toBe(false);
    expect(audienceWithin('app-evil', 'app')).toBe(false);
  });

  it('规范化载荷：数组顺序无关、字段篡改/分隔符注入不碰撞', () => {
    const a = root().contract;
    const b = { ...a, capabilities: [...a.capabilities].reverse() };
    expect(canonicalPayload(a)).toBe(canonicalPayload(b));
    expect(canonicalPayload(a)).not.toBe(canonicalPayload({ ...a, onBehalfOf: 'user:bob' }));
    expect(canonicalPayload({ ...a, audience: 'a|b' })).not.toBe(canonicalPayload({ ...a, id: 'b', audience: 'a' }));
  });

  it('revoke：版本号递增、撤销后 fail、旧签名验新契约失败', () => {
    const { contract, signature } = root();
    const rv = revoke(contract, sign)!;
    expect(rv.contract.revokeVersion).toBe(1);
    expect(isActive(rv.contract, NOW)).toBe(false);
    expect(verify(rv.contract, signature, sign)).toBe(false);
    expect(verify(rv.contract, rv.signature, sign)).toBe(true);
  });
});

describe('A-14 决策点 + 审计链（落地判据）', () => {
  const digest = hash.hash(canonicalPayload(root().contract));
  const req = (cap: never, resource: string, now = NOW): AccessRequest => ({ capability: cap, resource, window: { now }, justification: {} });

  it('段级匹配：** 仅末段吸收、裸前缀/中间 ** 不放行、空串拒绝', () => {
    expect(segmentMatch('repo.src.**', 'repo.src.index')).toBe(true);
    expect(segmentMatch('a.**.b', 'a.x.y')).toBe(false);
    expect(segmentMatch('read', 'read.secret')).toBe(false);
    expect(segmentMatch('', '')).toBe(false);
  });

  it('decide：allow / deny 覆盖 allow / 默认拒绝 / ask / kind 字段齐全', () => {
    const { contract } = root();
    const allow = decide(contract, req('fs.read' as never, 'repo.src.index'), digest, 'app') as never as Record<string, unknown>;
    expect(allow.code).toBe('OK');
    expect(allow.kind).toBe('allow');
    const deny = decide(contract, req('fs.read' as never, 'repo.src.secrets'), digest, 'app') as never as Record<string, unknown>;
    expect(deny.reason).toBe('deny-overrides-allow');
    expect(deny.kind).toBe('deny');
    const noAllow = decide(contract, req('fs.read' as never, 'etc.passwd'), digest, 'app') as never as Record<string, unknown>;
    expect(noAllow.reason).toBe('deny-by-default');
    const ask = decide(contract, req('shell.exec' as never, 'repo.src.index'), digest, 'app') as never as Record<string, unknown>;
    expect(ask.kind).toBe('ask');
  });

  it('decide fail-closed：未知能力/过期/受众不符 → 结构化错误不可重试', () => {
    const { contract } = root();
    const unknown = decide(contract, req('sudo' as never, 'x'), digest, 'app');
    expect(isDecisionError(unknown)).toBe(true);
    expect((unknown as never as { code: string }).code).toBe('UNKNOWN_CAPABILITY');
    expect((unknown as never as { retryable: boolean }).retryable).toBe(false);
    expect((decide(contract, req('fs.read' as never, 'x', NOW + 20000), digest, 'app') as never as { code: string }).code).toBe('EXPIRED');
    expect((decide(contract, req('fs.read' as never, 'x'), digest, 'other') as never as { code: string }).code).toBe('AUDIENCE_MISMATCH');
  });

  it('审计链：追加/校验通过；篡改决策/换约/断链均被检测', () => {
    const { contract } = root();
    const allow = decide(contract, req('fs.read' as never, 'repo.src.index'), digest, 'app') as never;
    const h = sha256Like();
    const c0 = appendEvidence(null, allow, NOW, h);
    const c1 = appendEvidence(c0, allow, NOW + 1, h);
    expect(verifyChain([c0, c1], digest, h)).toBe(true);
    const tampered = [{ ...c1, decision: { ...c1.decision, reason: 'faked' } }];
    expect(verifyChain(tampered, digest, h)).toBe(false);
    expect(verifyChain([c0, c1], hash.hash('other'), h)).toBe(false);
    const broken = [{ ...c0 }, { ...c1, prevHash: 'deadbeef' }];
    expect(verifyChain(broken, digest, h)).toBe(false);
  });
});

describe('A-14 撤销登记簿 + gateway 叠加校验（落地判据）', () => {
  it('撤销登记簿：标记后旧版本 fail；rootId 级联撤销子契约', () => {
    const reg = new RevocationRegistry(sign);
    const { contract } = root();
    const child = delegate(contract, { childId: 'c1', capabilities: ['fs.read'] as never[], constraints: {}, audience: 'app.tool' }, sign, NOW)!;
    reg.register(contract.id, contract.onBehalfOf, null);
    reg.register(child.contract.id, child.contract.onBehalfOf, contract.id);
    expect(reg.isRevoked(contract.id, 0, sign)).toBe(false);
    reg.revoke(contract.id, 1, sign);
    expect(reg.isRevoked(contract.id, 0, sign)).toBe(true); // 旧凭证 fail
    expect(reg.isRevoked(child.contract.id, 0, sign)).toBe(true); // 级联到子契约
  });

  it('撤销签名伪造被拒（登记簿只认构造时绑定的服务端 signer）', () => {
    const reg = new RevocationRegistry(sign);
    reg.register('root', 'user:alice', null);
    const fake = demoSignPort(hash, 'attacker-key');
    expect(reg.revoke('root', 999, fake)).toBe(false); // 攻击者 key 指纹不符
    expect(reg.isRevoked('root', 0, sign)).toBe(false);
  });

  it('落地审查回归：随机签名密钥 / 带点工具名映射 / 资源路径语义', () => {
    // A-1：未配 signingKey 时用随机密钥，两次构造不同，猜测 key 无法伪造
    const a1 = new ContractAuthority({ hasher: hash });
    const a2 = new ContractAuthority({ hasher: hash });
    expect(a1.signer.sign('probe')).not.toBe(a2.signer.sign('probe'));
    const rootSigned = a1.issueRoot('victim');
    const guess = demoSignPort(hash, 'codelens-contract-local-key');
    const forged = { ...rootSigned.contract, capabilities: ['shell.exec' as never] };
    expect(a1.signer.verify(canonicalPayload(forged), guess.sign(canonicalPayload(forged))!)).toBe(false);
    // 写真真 bug：带点内置工具名不能误判为 mcp.call
    expect(toolToCapability('calc.evaluate')).toBe('other');
    expect(toolToCapability('mcp__foo__bar')).toBe('mcp.call');
    // A-5：资源路径不加 cap 前缀，自定义 allowPaths 可匹配
    const r = toolToResource('fs.read', { path: 'repo/src/a.ts' });
    expect(r).toBe('repo.src.a.ts');
    expect(segmentMatch('repo.**', r)).toBe(true);
  });

  it('gateway 叠加校验：无契约上下文向后兼容；注入契约后越权/过期被拦', () => {
    // 无 contractGate → 直接放行现有结果（向后兼容）
    expect(applyContractGate({ ok: true, code: 'OK' } as never)).toEqual({ ok: true, code: 'OK' });
    // 注入契约 + 未知能力 → 结构化拒绝
    const { contract, signature } = root();
    const ctx: ContractGateContext = {
      contract, signature, sign, hash, audience: 'app', now: NOW,
      request: { capability: 'sudo' as never, resource: 'repo.src.index', window: { now: NOW } },
      contractDigest: hash.hash(canonicalPayload(contract)),
    };
    const gated = applyContractGate({ ok: true, code: 'OK' } as never, ctx);
    expect(gated.ok).toBe(false);
    expect((gated as never as { code: string }).code).toBe('CONTRACT_DENIED');
  });
});
