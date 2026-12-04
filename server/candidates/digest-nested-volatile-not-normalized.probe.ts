import { argsDigest, canonicalizeArgs } from '../src/utils/digest.js';

export async function runProbe(): Promise<void> {
  let returned = false;
  let message = '';
  try {
    const a = argsDigest({ o: { timeoutMs: 1 } });
    const b = argsDigest({ o: { timeoutMs: 2 } });
    const c = argsDigest({ o: { maxBytes: 1024 } });
    const d = argsDigest({ o: { maxBytes: 2048 } });
    const left = canonicalizeArgs({ o: { timeoutMs: 1, maxBytes: 100 } }, true);
    const right = canonicalizeArgs({ o: { timeoutMs: 2, maxBytes: 200 } }, true);
    returned = true;
    message = `timeoutEqual=${a === b};maxBytesEqual=${c === d};canonicalEqual=${JSON.stringify(left) === JSON.stringify(right)}`;
  } catch (error) {
    message = String(error);
  }
  const kind = returned ? 'ok' : 'internal';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok: returned,
    message: message.slice(0, 160),
  }));
  if (premature) process.exit(2);
}

runProbe();
