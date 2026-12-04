import * as toolNameModule from '../src/utils/tool-name.js';

export async function runProbe(): Promise<void> {
  const mod = toolNameModule as unknown as {
    sanitizeToolName: (name: string) => string;
    uniquifyWireNames: (canonicals: string[]) => unknown;
  };

  let kind = 'ok';
  let ok = true;
  let message = '';
  let detail = '';

  try {
    const long = 'a'.repeat(63) + '_' + 'bcdefghijklmnop';
    const sanitized = mod.sanitizeToolName(long);
    const wires = mod.uniquifyWireNames([long, long, 'a'.repeat(63) + '_']);
    const wireList = Array.isArray(wires)
      ? wires
      : wires instanceof Map
        ? [...wires.values()]
        : wires;
    detail =
      'sanitized=' +
      String(sanitized) +
      '; endsWithUnderscore=' +
      String(String(sanitized).endsWith('_')) +
      '; wires=' +
      JSON.stringify(wireList);
  } catch (e) {
    kind = 'internal';
    ok = false;
    message = e instanceof Error ? e.message : String(e);
  }

  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log(
    'PROBE_RESULT=' +
      JSON.stringify({
        reachedBehavior: !premature,
        kind,
        ok,
        message: (kind === 'ok' ? detail : message).slice(0, 160),
      }),
  );
  if (premature) process.exit(2);
}
runProbe();
