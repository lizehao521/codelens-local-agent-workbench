import { parseTscOutput } from '../src/tools/builtin/type-check.tool.js';

type ParsedDiagnostics = { errors: Array<{ file?: string; line?: number; column?: number; code?: string }>; total: number };

export async function runProbe(): Promise<void> {
  const overlong = `src/a.ts(1,1): error TS1005: ${'x'.repeat(9000)}`;
  let ok = false;
  let kind = 'ok';
  let message = '';
  let reached = false;
  try {
    const parsed = (parseTscOutput as unknown as (output: string) => ParsedDiagnostics)(overlong);
    ok = parsed.total === 1 && parsed.errors.length === 1;
    reached = true;
    kind = ok ? 'ok' : 'miscounted';
    message = JSON.stringify({ total: parsed.total, errors: parsed.errors.length }).slice(0, 160);
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    reached = /tsc|diagnostic|parse/i.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  }
  console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: reached, kind, ok, message }));
  if (!reached) process.exit(2);
}
runProbe();