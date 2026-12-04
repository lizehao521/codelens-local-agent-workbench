import { safeEqualHex } from '../src/utils/hash.js';

export async function runProbe(): Promise<void> {
  const result = safeEqualHex('', '');
  const r = {
    ok: result,
    error: undefined as { kind: string; message?: string } | undefined,
  };
  const kind = r.error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok: r.ok,
    message: `safeEqualHex('','')=${String(result)}`,
  }));
  if (premature) process.exit(2);
}
runProbe();
