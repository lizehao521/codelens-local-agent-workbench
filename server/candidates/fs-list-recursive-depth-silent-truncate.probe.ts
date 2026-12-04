import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fsListTool } from '../src/tools/builtin/fs-list.tool.js';

export async function runProbe(): Promise<void> {
  const base = mkdtempSync(join(process.cwd(), 'probe-fs-list-'));
  try {
    mkdirSync(join(base, 'a/b/c/d/e/f/g'), { recursive: true });
    writeFileSync(join(base, 'a/b/c/d/e/f/g/leaf.txt'), 'x');
    const ctx = { sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
      sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };
    const r = await fsListTool.handler!({ path: relative(process.cwd(), base), recursive: true }, ctx);
    const kind = r.error?.kind ?? 'ok';
    const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
    console.log('PROBE_RESULT=' + JSON.stringify({
      reachedBehavior: !premature, kind, ok: r.ok,
      message: String(r.error?.message ?? '').slice(0, 160),
    }));
    if (premature) {
      rmSync(base, { recursive: true, force: true });
      process.exit(2);
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
runProbe();
