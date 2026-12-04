import { existsSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { probeSandboxWritable } from '../src/utils/sandbox-probe.js';

export async function runProbe(): Promise<void> {
  const parentAbs = join(
    process.cwd(),
    `probe-nonexistent-sandbox-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const rootAbs = join(parentAbs, 'nested', 'root');
  const root = relative(process.cwd(), rootAbs);

  let r: { ok: boolean; error?: { kind?: string } };
  try {
    r = { ok: probeSandboxWritable(root, 0) };
  } catch {
    r = { ok: false, error: { kind: 'internal' } };
  }

  const created = existsSync(rootAbs);
  const ancestorCreated = existsSync(parentAbs);
  rmSync(parentAbs, { recursive: true, force: true });

  const kind = r.error?.kind ?? (r.ok ? 'ok' : 'not_writable');
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok: r.ok,
    message: `probeSandboxWritable(${root}, 0)=${r.ok}; created=${created}; ancestorCreated=${ancestorCreated}`.slice(0, 160),
  }));
  if (premature) process.exit(2);
}

runProbe();
