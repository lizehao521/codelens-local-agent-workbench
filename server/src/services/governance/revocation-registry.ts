/**
 * 撤销登记簿 —— 权限契约的共享撤销状态（装配层组件）。
 *
 * 背景（A-14 B 对抗 F1/F3 写真确认）：纯函数契约层无共享状态，revoke() 只返回新对象，
 * 旧的 {contract,signature} 副本仍可验签通过；已签子契约也不会随根撤销自动失效。
 * 真正的全链撤销必须有本登记簿：按 contract.id → 最高 revokeVersion，并按 rootId 级联。
 *
 * 设计要点：
 *  1. 服务端签名身份绑定：构造时注入服务端 SignPort，用固定探针载荷的签名作「签名者指纹」；
 *     revoke 传入的 signer 指纹不匹配 → 拒绝（攻击者无法用自己 key 伪造/解撤销）。
 *  2. fail-closed：id 未登记 → isRevoked 返回 true（未登记即不可信）。
 *  3. 单调：revokeVersion 只增不减，低版本撤销请求被忽略。
 *  4. 级联：register 声明 rootId，revoke(root) 把全部后代一并标记（由根签名传递）。
 *  5. 纯内存 + 可注入：不碰 DB/网络（红线），持久化可后续注入序列化钩子。
 */
import { canonicalPayload, type PermissionContract, type SignPort } from './permission-contract.js';

interface Entry {
  revokeVersion: number;
  rootId: string | null;
  revokeSignature: string | null;
}

const SIGNER_PROBE = '__revocation_signer_probe__';
/** 构造撤销签名载荷（固定格式，防拼接歧义）。 */
function revokePayload(id: string, version: number, rootId: string | null): string {
  return [id, String(version), rootId ?? ''].map(s => `${s.length}:${s}`).join('|');
}

export class RevocationRegistry {
  /** 服务端签名者指纹：构造时固定，revoke 只认它，攻击者 key 无法伪造撤销。 */
  private readonly signerFingerprint: string;
  private readonly entries = new Map<string, Entry>();
  private readonly children = new Map<string, Set<string>>();

  constructor(private readonly serverSigner: SignPort) {
    this.signerFingerprint = serverSigner.sign(SIGNER_PROBE) ?? '';
  }

  /** 校验传入 signer 是否与服务端绑定一致（不传则视为服务端本尊）。 */
  private isServerSigner(sign?: SignPort): boolean {
    if (!sign) return true;
    try { return sign.sign(SIGNER_PROBE) === this.signerFingerprint; } catch { return false; }
  }

  /**
   * 登记契约。rootId 为父契约 id（子契约级联用），根契约传 null。
   * 重复登记同 id 不重置已撤销版本（单调）。
   */
  register(id: string, onBehalfOf: string, rootId: string | null): void {
    if (typeof id !== 'string' || !id) return;
    if (!this.entries.has(id)) {
      this.entries.set(id, { revokeVersion: 0, rootId, revokeSignature: null });
    }
    if (rootId) {
      if (!this.children.has(rootId)) this.children.set(rootId, new Set());
      this.children.get(rootId)!.add(id);
    }
    void onBehalfOf; // 原始用户由契约自身 onBehalfOf 承载，级联按 rootId 树进行
  }

  /** 登记已签发契约：先验签再登记，未验签的契约不得进入登记簿。 */
  registerFromContract(contract: PermissionContract, signature: string, rootId: string | null): boolean {
    if (!contract || typeof contract.id !== 'string' || !contract.id) return false;
    if (!this.serverSigner.verify(canonicalPayload(contract), signature)) return false;
    this.register(contract.id, contract.onBehalfOf, rootId);
    return true;
  }

  /**
   * 撤销契约（含全部后代）。version 必须 > 当前版本，且 signer 必须是服务端本尊。
   * 返回是否生效。级联只标记后代版本，由根签名传递（无独立签名）。
   */
  revoke(id: string, version: number, sign?: SignPort, rootId: string | null = null): boolean {
    if (!this.isServerSigner(sign)) return false; // 攻击者 key 直接拒绝
    const entry = this.entries.get(id);
    if (!entry || !Number.isInteger(version) || version <= entry.revokeVersion) return false;
    const payload = revokePayload(id, version, rootId ?? entry.rootId);
    const proof = this.serverSigner.sign(payload);
    if (!proof || !this.serverSigner.verify(payload, proof)) return false; // fail-closed
    entry.revokeVersion = version;
    entry.revokeSignature = proof;
    this.cascadeRevoke(id, version);
    return true;
  }

  /** 按 rootId 树深度优先级联撤销后代。 */
  private cascadeRevoke(rootId: string, version: number): void {
    const kids = this.children.get(rootId);
    if (!kids) return;
    for (const kid of kids) {
      const e = this.entries.get(kid);
      if (e && version > e.revokeVersion) {
        e.revokeVersion = version;
        e.revokeSignature = null;
      }
      this.cascadeRevoke(kid, version);
    }
  }

  /** 判定版本是否已撤销。fail-closed：未登记 / 非整数版本 → true。 */
  isRevoked(id: string, version: number, sign?: SignPort): boolean {
    void sign;
    if (typeof id !== 'string' || !id || !Number.isInteger(version)) return true;
    const entry = this.entries.get(id);
    if (!entry) return true;
    // revokeVersion=0 是「未撤销」初态，不是「撤销到版本 0」。只有 >0 才表示确实撤销过。
    if (entry.revokeVersion <= 0) return false;
    return version <= entry.revokeVersion;
  }

  versionOf(id: string): number { return this.entries.get(id)?.revokeVersion ?? -1; }
  get size(): number { return this.entries.size; }
}
