/**
 * 权限契约权威服务 —— 装配层门面（A-14 落地）。
 *
 * 职责：集中持有服务端签名器、哈希器、撤销登记簿、以及「会话 → 活跃契约」映射，
 * 向 gateway 调用点提供可选的 ContractGateContext。
 *
 * 启用语义（数据驱动，向后兼容）：
 *  - 只有显式为某会话签发契约（issueRoot）后，该会话的工具调用才走契约叠加校验；
 *  - 未签契约的会话 gateFor() 返回 undefined → runGateway 原样放行，现有行为不变。
 *  这样落地「能力可用」但不擅自改变默认执行语义（红线：保护现有 2424 测试）。
 *
 * 纯内存：不碰 DB/网络/文件。服务端签名密钥由装配层注入（应来自受保护环境，非 Agent 可写根）。
 */
import { randomBytes } from 'node:crypto';
import {
  canonicalPayload, delegate, demoSignPort,
  KNOWN_CAPABILITIES, type Capability, type PermissionContract, type SignPort, type HashPort,
  type DelegateSpec,
} from './permission-contract.js';
import { RevocationRegistry } from './revocation-registry.js';
import { sha256Like, type AccessRequest } from './decision-audit.js';
import type { ContractGateContext } from './contract-gate.js';

interface ActiveContract {
  contract: PermissionContract;
  signature: string;
}

/** 内置工具的精确能力映射（不靠 includes('.')——内置工具名如 calc.evaluate 也带点，不能误判为 mcp）。 */
const BUILTIN_CAPABILITY: Record<string, Capability> = {
  'fs.read': 'fs.read', 'fs.list': 'fs.read', 'fs.glob': 'fs.read', 'code.search': 'fs.read',
  'fs.write': 'fs.write',
  'sys.exec': 'shell.exec', 'rsi.exec': 'shell.exec', 'eval.run': 'shell.exec',
  'test.run': 'shell.exec', 'type.check': 'shell.exec', 'code.check': 'shell.exec',
  'http.request': 'net.fetch', 'web.search': 'net.fetch',
  'agent.verify': 'agent.spawn',
};
/** 工具名 → 能力动词（未知工具归 other；other 不在白名单，需显式授权才放行）。 */
export function toolToCapability(toolName: string): Capability {
  const n = String(toolName || '');
  if (BUILTIN_CAPABILITY[n]) return BUILTIN_CAPABILITY[n];
  // MCP 工具用 mcp__ 前缀标识（CodeLens 约定）；不用 includes('.')，避免误伤内置带点工具名。
  if (n.startsWith('mcp__')) return 'mcp.call';
  return 'other';
}

/**
 * 从工具参数提取资源标识（点分格式，与契约 ResourceConstraint 的段级匹配对齐）。
 * A-5 修复：资源即路径本身，**不加 cap 前缀**——契约 allowPaths 是资源路径 glob（如 'repo.**'），
 * 加 'cap.' 前缀会让任何自定义路径约束永远不匹配（默认 ['**'] 掩盖了它）。
 */
export function toolToResource(toolName: string, args: Record<string, unknown>): string {
  const raw = typeof args.path === 'string' ? args.path
    : typeof args.newPath === 'string' ? args.newPath
    : typeof args.url === 'string' ? args.url
    : typeof args.command === 'string' ? args.command
    : typeof args.pattern === 'string' ? args.pattern
    : '';
  // 归一化：去协议/前导尾斜杠，按 / . \ 分段，保留路径语义；空资源退化为工具名分段。
  const cleaned = raw.replace(/^https?:\/\//, '').replace(/^\/+|\/+$/g, '').split(/[/.\\]/).filter(Boolean).join('.');
  return cleaned || String(toolName || 'unknown').replace(/[^a-zA-Z0-9]/g, '.');
}

export class ContractAuthority {
  readonly signer: SignPort;
  readonly hasher: HashPort;
  readonly revocations: RevocationRegistry;
  private readonly active = new Map<string, ActiveContract>();

  constructor(opts?: {
    /** 服务端签名密钥（受保护环境注入）；缺省用内置默认（仅开发/测试）。 */
    signingKey?: string;
    signer?: SignPort;
    hasher?: HashPort;
  }) {
    this.hasher = opts?.hasher ?? sha256Like();
    // A-1/B 对抗真问题：未配 signingKey 时用硬编码兜底 → 攻击者可预测签名伪造契约。
    // 改为启动时随机密钥（不可预测；契约表本就内存态、重启即失效，语义一致）。
    const signingKey = opts?.signingKey || randomBytes(32).toString('hex');
    this.signer = opts?.signer ?? demoSignPort(this.hasher, signingKey);
    this.revocations = new RevocationRegistry(this.signer);
  }

  /** 为会话签发根契约（初始授予全部已知能力 + 默认约束）。返回签名后的契约。 */
  issueRoot(sessionId: string, opts?: {
    capabilities?: Capability[];
    audience?: string;
    expiresAt?: number;
    onBehalfOf?: string;
    constraints?: PermissionContract['constraints'];
  }): { contract: PermissionContract; signature: string } {
    const now = Date.now();
    const contract: PermissionContract = {
      id: `root:${sessionId}`,
      capabilities: [...(opts?.capabilities ?? KNOWN_CAPABILITIES)],
      constraints: opts?.constraints ?? {
        allowPaths: ['**'], denyPaths: [], allowHosts: ['**'], denyHosts: [],
        allowCmds: ['**'], denyCmds: [],
      },
      audience: opts?.audience ?? `session:${sessionId}`,
      issuedAt: now - 1,
      expiresAt: opts?.expiresAt ?? now + 24 * 3600 * 1000,
      onBehalfOf: opts?.onBehalfOf ?? `session:${sessionId}`,
      depth: 0,
      revokeVersion: 0,
    };
    const signature = this.signer.sign(canonicalPayload(contract))!;
    this.active.set(sessionId, { contract, signature });
    this.revocations.register(contract.id, contract.onBehalfOf, null);
    return { contract, signature };
  }

  /** 为会话派生子契约（委托链：能力只减不增、deny 只增不减）。 */
  delegateFor(sessionId: string, spec: DelegateSpec): { contract: PermissionContract; signature: string } | null {
    const active = this.active.get(sessionId);
    if (!active) return null;
    const derived = delegate(active.contract, spec, this.signer, Date.now());
    if (!derived) return null;
    this.revocations.register(derived.contract.id, derived.contract.onBehalfOf, active.contract.id);
    return derived;
  }

  /** 撤销会话根契约（级联全部子契约）。 */
  revokeSession(sessionId: string): boolean {
    const active = this.active.get(sessionId);
    if (!active) return false;
    return this.revocations.revoke(active.contract.id, active.contract.revokeVersion + 1, this.signer);
  }

  /** 会话是否已签发契约（未签发 = 不启用契约校验）。 */
  hasContract(sessionId: string): boolean { return this.active.has(sessionId); }

  /**
   * 产出某次工具调用的契约上下文。未签契约的会话返回 undefined（→ gateway 原样放行）。
   */
  gateFor(sessionId: string, toolName: string, args: Record<string, unknown>, now = Date.now()): ContractGateContext | undefined {
    const active = this.active.get(sessionId);
    if (!active) return undefined;
    const request: AccessRequest = {
      capability: toolToCapability(toolName),
      resource: toolToResource(toolName, args),
      window: { now },
    };
    return {
      contract: active.contract,
      signature: active.signature,
      sign: this.signer,
      hash: this.hasher,
      audience: active.contract.audience,
      now,
      request,
      contractDigest: this.hasher.hash(canonicalPayload(active.contract)),
      registry: this.revocations,
    };
  }
}
