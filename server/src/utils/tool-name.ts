/**
 * Dual-track tool naming: canonical dotted names inside the platform, sanitized
 * underscore names on the wire. Single implementation shared by the normalizer,
 * the registry and the executor so sanitize/reverse can never drift apart.
 */

export const CANONICAL_NAME_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
/** Wire-name shape: sanitizeToolName 的输出形态（单段下划线，边界已修剪）。 */
export const WIRE_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const MAX_WIRE_LENGTH = 64;

/**
 * Rejects malformed canonical names at registration time, not at request time.
 * 双轨约定不变：点号规范名或它的下划线线名形态都算合法（sanitize 的输出必须能回喂校验）。
 */
export function assertCanonicalName(name: string): void {
  if (!CANONICAL_NAME_RE.test(name) && !isWellFormedWireName(name)) {
    throw new Error(
      `invalid canonical tool name "${name}": must match ${CANONICAL_NAME_RE.source} or be a sanitized wire name (${WIRE_NAME_RE.source}, no "__", no edge "_")`,
    );
  }
}

/** 线名不变量：单段、无连续下划线、边界不残留下划线、不超上限。 */
function isWellFormedWireName(name: string): boolean {
  return (
    WIRE_NAME_RE.test(name) &&
    name.length <= MAX_WIRE_LENGTH &&
    !name.includes('__') &&
    !name.startsWith('_') &&
    !name.endsWith('_')
  );
}

/**
 * Canonical -> wire. Dots and every character outside `[a-zA-Z0-9_-]` collapse to `_`,
 * runs collapse, edges are trimmed, non-leading-letter results get a `t_` prefix,
 * and the result is capped at 64 characters.
 */
export function sanitizeToolName(canonical: string): string {
  const collapsed = canonical
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  const prefixed = /^[a-zA-Z]/.test(collapsed) ? collapsed : `t_${collapsed}`;
  // 截断点可能正好落在分隔符上，因此边界修剪必须在 cap 之后再补一次：
  // 否则线名以 `_` 收尾，uniquifyWireNames 再拼 `_N` 后缀就会出现 `__`，
  // 与「下划线连续折叠」的约定自相矛盾。
  return trimWireEdges(prefixed.slice(0, MAX_WIRE_LENGTH));
}

/** 修剪线名两端的下划线，并保证结果非空（极端全分隔符输入回退为 `t`）。 */
function trimWireEdges(name: string): string {
  const trimmed = name.replace(/^_+/, '').replace(/_+$/, '');
  return trimmed.length > 0 ? trimmed : 't';
}

/**
 * Wire -> lookup key. Providers vary on case and stray whitespace; normalize before
 * hitting the reverse index so `HTTP_Request` and `http_request` resolve identically.
 */
export function normalizeWireName(wire: string): string {
  return wire.trim().toLowerCase();
}

export function buildReverseIndex(defs: readonly { name: string; wireName: string }[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const def of defs) {
    // 双轨注册：canonical 点号名（平台内部用）+ wire 下划线名（外部 provider 用）
    // 模型可能发 `fs.list`（canonical）也可能发 `fs_list`（wire），两条都要能 resolve。
    for (const rawKey of [def.name, def.wireName]) {
      const key = normalizeWireName(rawKey);
      // First registration wins: later conflicts were already suffixed at registration.
      if (!index.has(key)) index.set(key, def.name);
    }
  }
  return index;
}

/** Resolves a wire name back to the canonical name, or null when unknown. */
export function resolveCanonical(index: ReadonlyMap<string, string>, wire: string): string | null {
  return index.get(normalizeWireName(wire)) ?? null;
}

/**
 * De-duplicates wire names across a registration batch by appending `_2`, `_3`, ...
 * Keeps the canonical names untouched.
 */
export function uniquifyWireNames(canonicals: readonly string[]): Map<string, string> {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  const occurrences = new Map<string, number>();
  for (const canonical of canonicals) {
    const base = sanitizeToolName(canonical);
    let candidate = base;
    let suffix = 2;
    while (taken.has(candidate)) {
      const suffixText = String(suffix);
      // 截断 base 时同样会落在分隔符上，必须再修剪一次边界，否则拼出 `__N`。
      const stem = trimWireEdges(base.slice(0, MAX_WIRE_LENGTH - suffixText.length - 1));
      candidate = `${stem}_${suffixText}`;
      suffix += 1;
    }
    taken.add(candidate);
    // 同一 canonical 在批量里重复出现时，Map 的 key 不能互相覆盖（否则丢条目）；
    // 后续出现用 `#n` 区分 key。`get(canonical)` 仍返回首个线名。
    const seen = (occurrences.get(canonical) ?? 0) + 1;
    occurrences.set(canonical, seen);
    result.set(seen === 1 ? canonical : `${canonical}#${seen}`, candidate);
  }
  return result;
}
