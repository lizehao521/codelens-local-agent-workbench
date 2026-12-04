import { fullTestVerdict } from '../src/tools/builtin/full-test-policy.js';

export async function runProbe(): Promise<void> {
  try {
    const verdict = fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', '--run']);
    const allowed = verdict === null;
    console.log('PROBE_RESULT=' + JSON.stringify({
      reachedBehavior: true,
      kind: allowed ? 'allowed' : 'rejected',
      ok: !allowed,
      message: allowed
        ? 'fullTestVerdict returned null for vitest --run'
        : 'fullTestVerdict returned a rejection verdict for vitest --run',
    }));
  } catch (err) {
    console.log('PROBE_RESULT=' + JSON.stringify({
      reachedBehavior: false,
      kind: 'internal',
      ok: false,
      message: String(err).slice(0, 160),
    }));
    process.exit(2);
  }
}
runProbe();
