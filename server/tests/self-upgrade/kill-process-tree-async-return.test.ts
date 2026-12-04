import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { killProcessTree } from '../../src/tools/builtin/process-tree.js';

const NODE_ALIVE = 'setInterval(()=>{}, 1000)';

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

async function spawnLiveChild(): Promise<number> {
  const child = spawn(process.execPath, ['-e', NODE_ALIVE], { stdio: 'ignore', detached: true });
  await once(child, 'spawn');
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const pid = child.pid;
  if (pid === undefined || !isAlive(pid)) throw new Error('setup: child process did not start');
  return pid;
}

async function spawnLiveTree(): Promise<{ parentPid: number; grandchildPid: number }> {
  const script = "const { spawn } = require('node:child_process'); const g = spawn(process.execPath, ['-e', 'setInterval(()=>{}, 1000)'], { stdio: 'ignore' }); process.stdout.write(String(g.pid) + '\\n'); setInterval(()=>{}, 1000);";
  const parent = spawn(process.execPath, ['-e', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
    detached: true,
  });
  const dataPromise = once(parent.stdout!, 'data');
  await once(parent, 'spawn');
  const [chunk] = await dataPromise;
  const grandchildPid = Number(String(chunk).trim());
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const parentPid = parent.pid;
  if (parentPid === undefined || !isAlive(parentPid)) throw new Error('setup: parent process did not start');
  if (!Number.isInteger(grandchildPid) || !isAlive(grandchildPid)) throw new Error('setup: grandchild process did not start');
  return { parentPid, grandchildPid };
}

describe('killProcessTree(pid) 返回即已同步终止目标进程', () => {
  it('返回后直接子进程必须已终止（信号 0 探测不再存活）', async () => {
    const pid = await spawnLiveChild();
    try {
      await killProcessTree(pid);
      expect(isAlive(pid)).toBe(false);
    } finally {
      forceKillTree(pid);
    }
  });

  it('返回后整棵进程树必须已终止（父进程与孙进程都不存活）', async () => {
    const { parentPid, grandchildPid } = await spawnLiveTree();
    try {
      await killProcessTree(parentPid);
      expect(isAlive(parentPid)).toBe(false);
      expect(isAlive(grandchildPid)).toBe(false);
    } finally {
      forceKillTree(parentPid);
      try {
        process.kill(grandchildPid, 'SIGKILL');
      } catch {}
    }
  });

  it('返回后立刻探测 PID 必须得到 ESRCH 错误码', async () => {
    const pid = await spawnLiveChild();
    try {
      await killProcessTree(pid);
      let caught: NodeJS.ErrnoException | undefined;
      try {
        process.kill(pid, 0);
      } catch (e) {
        caught = e as NodeJS.ErrnoException;
      }
      expect(caught).toBeDefined();
      expect(caught!.code).toBe('ESRCH');
    } finally {
      forceKillTree(pid);
    }
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/tools/builtin/process-tree.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/process-tree.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/tools/builtin/process-tree.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

