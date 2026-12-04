import { spawn, spawnSync } from 'node:child_process';
import { killProcessTree } from '../src/tools/builtin/process-tree.js';

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

function forceKillTree(pid: number): void {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {}
  try {
    process.kill(pid, 'SIGKILL');
  } catch {}
}

export async function runProbe(): Promise<void> {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], {
    stdio: 'ignore',
    detached: true,
  });
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', () => resolve());
    child.once('error', reject);
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const pid = child.pid;
  let r: { ok: boolean; error?: { kind: string; message?: string } } = {
    ok: false,
    error: { kind: 'internal', message: 'probe did not run' },
  };
  try {
    if (pid === undefined) throw new Error('probe failed to obtain child pid');
    await killProcessTree(pid);
    r = isAlive(pid)
      ? {
          ok: false,
          error: {
            kind: 'still_alive',
            message: 'target process is still alive immediately after killProcessTree returned',
          },
        }
      : { ok: true };
  } catch (e) {
    r = { ok: false, error: { kind: 'internal', message: String((e as Error).message) } };
  } finally {
    if (pid !== undefined) forceKillTree(pid);
  }
  const kind = r.error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log(
    'PROBE_RESULT=' +
      JSON.stringify({
        reachedBehavior: !premature,
        kind,
        ok: r.ok,
        message: String(r.error?.message ?? '').slice(0, 160),
      }),
  );
  if (premature) process.exit(2);
}
runProbe();
