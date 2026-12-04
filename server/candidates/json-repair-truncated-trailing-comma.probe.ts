import { repairJson } from '../src/utils/json-repair.js';

export async function runProbe(): Promise<void> {
  let ok = false;
  let kind = 'ok';
  let message = '';
  let reached = false;
  try {
    const r = repairJson('{"a": 1,') as unknown as { ok: boolean; value?: unknown; error?: unknown };
    ok = r.ok === true;
    reached = true;
    kind = r.ok ? 'ok' : 'repair_failed';
    message = JSON.stringify({ ok: r.ok, value: r.value ?? null, error: String(r.error ?? '').slice(0, 100) }).slice(0, 160);
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    reached = /repair|json/i.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  }
  console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: reached, kind, ok, message }));
  if (!reached) process.exit(2);
}

runProbe();