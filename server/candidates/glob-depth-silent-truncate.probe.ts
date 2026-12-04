import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import * as builtin from '../src/tools/builtin/index.js';

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

function getGlobTool(): any {
  const anyBuiltin = builtin as Record<string, any>;
  const direct = anyBuiltin.fsGlobTool ?? anyBuiltin.fsGlob ?? anyBuiltin.globTool;
  if (direct && typeof direct.handler === 'function') return direct;
  const byName = Object.values(anyBuiltin).find((v: any) => {
    if (!v || typeof v !== 'object' || typeof v.handler !== 'function') return false;
    const name = String(v.name ?? v.id ?? v.toolName ?? '');
    return name === 'fs.glob' || name === 'fs_glob' || name === 'glob' || /glob/i.test(name);
  });
  if (byName) return byName;
  throw new Error('fs.glob tool not found in builtin index');
}

export async function runProbe(): Promise<void> {
  let ok = false;
  let kind = 'ok';
  let message = '';
  let reached = false;
  let root = '';
  try {
    root = await mkdtemp(path.join(process.cwd(), 'probe-glob-'));
    await mkdir(path.join(root, 'l1'), { recursive: true });
    await writeFile(path.join(root, 'l1', 'a.ts'), 'export const probe = 1;\n');
    const tool = getGlobTool();
    const r = await tool.handler!({ pattern: '**/*.ts' }, ctx);
    ok = r.ok === true;
    reached = true;
    kind = r.ok ? 'ok' : String(r.error?.kind ?? 'unknown');
    message = JSON.stringify(String(JSON.stringify(r.data ?? r.error ?? {})).slice(0, 140));
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    reached = /glob|walk|builtin/i.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  } finally {
    if (root) await rm(root, { recursive: true, force: true });
  }
  console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: reached, kind, ok, message }));
  if (!reached) process.exit(2);
}

runProbe();