import * as fs from 'node:fs';
import { resolveInSandbox } from '../src/tools/builtin/path-jail.js';

export async function runProbe(): Promise<void> {
  const ctx = { sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };
  const name = '..probe-' + process.pid + '-' + Date.now() + '.md';
  fs.writeFileSync(name, 'x');
  try {
    const r = await (resolveInSandbox as any)(ctx.sandboxRoot, name);
    const kind = r.ok ? 'ok' : (r.code ?? r.error?.kind ?? 'unknown');
    const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
    console.log('PROBE_RESULT=' + JSON.stringify({
      reachedBehavior: !premature,
      kind,
      ok: r.ok,
      message: String(r.message ?? r.error?.message ?? r.code ?? '').slice(0, 160),
    }));
    if (premature) process.exit(2);
  } finally {
    fs.rmSync(name, { force: true });
  }
}

runProbe();
