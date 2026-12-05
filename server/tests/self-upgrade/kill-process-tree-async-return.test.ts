import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { killProcessTree } from '../../src/tools/builtin/process-tree.js';
import { judgeProcessDeath } from '../../src/tools/builtin/process-death-verdict.js';
import { getProcessDeathConfig } from '../../src/tools/builtin/process-death-config.js';

const NODE_ALIVE = 'setInterval(()=>{}, 1000)';

/** 采集 /proc/<pid>/stat：返回 { state, starttime }，读不到返回 undefined。 */
function readProc(pid: number): { state: string; starttime: string } | undefined {
  if (process.platform !== 'linux') return undefined;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // comm 字段 (…) 可能含空格/括号，取最后一个 ')' 之后的第一个 token 才是 state。
    const rest = stat.slice(stat.lastIndexOf(')') + 2).trim().split(' ');
    return { state: rest[0], starttime: rest[19] }; // field 22 starttime, index 19（去掉 pid/comm 后）
  } catch {
    return undefined;
  }
}

/** 信号 0 探测：true=PID 存在，false=ESRCH。 */
function signalOk(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 判定目标进程「是否已终止」。
 *
 * 采集事实（signal 0 + /proc state/starttime）在本函数完成，判定交给判决模块
 * judgeProcessDeath —— 把「信号预判僵尸」的启发式收敛到一处、可单测、可证伪。
 * 等待上限/步长/PID 复用开关走治理配置 getProcessDeathConfig()（见治理方案）。
 * 超时仍在存活态 → 返回 true，保持断言可证伪：真活着的进程不会被误判为已死。
 */
function isAlive(pid: number, expectedStarttime?: string): boolean {
  const cfg = getProcessDeathConfig();
  const deadline = Date.now() + cfg.deathWaitMs;
  for (;;) {
    const proc = readProc(pid);
    const verdict = judgeProcessDeath({
      signalOk: signalOk(pid),
      state: proc?.state,
      expectedStarttime: cfg.pidReuseGuard ? expectedStarttime : undefined,
      currentStarttime: cfg.pidReuseGuard ? proc?.starttime : undefined,
    });
    if (verdict.terminated) return false;
    if (Date.now() >= deadline) return true;
    sleepSync(cfg.pollStepMs);
  }
}

/** 同步睡眠：Atomics.wait 在主线程可用，不占用 CPU。 */
function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      /* 兜底忙等 */
    }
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

/** 进程身份：pid + starttime 指纹（用于 PID 复用校验）。 */
interface ProcIdentity { pid: number; starttime?: string }

async function spawnLiveChild(): Promise<ProcIdentity> {
  const child = spawn(process.execPath, ['-e', NODE_ALIVE], { stdio: 'ignore', detached: true });
  await once(child, 'spawn');
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const pid = child.pid;
  const starttime = pid === undefined ? undefined : readProc(pid)?.starttime;
  if (pid === undefined || !isAlive(pid, starttime)) throw new Error('setup: child process did not start');
  return { pid, starttime };
}

async function spawnLiveTree(): Promise<{
  parent: ProcIdentity; grandchild: ProcIdentity;
}> {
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
  const parentStart = parentPid === undefined ? undefined : readProc(parentPid)?.starttime;
  const grandchildStart = readProc(grandchildPid)?.starttime;
  if (parentPid === undefined || !isAlive(parentPid, parentStart)) throw new Error('setup: parent process did not start');
  if (!Number.isInteger(grandchildPid) || !isAlive(grandchildPid, grandchildStart)) throw new Error('setup: grandchild process did not start');
  return {
    parent: { pid: parentPid, starttime: parentStart },
    grandchild: { pid: grandchildPid, starttime: grandchildStart },
  };
}

describe('killProcessTree(pid) 返回即已同步终止目标进程', () => {
  it('返回后直接子进程必须已终止（判决模块：不再存活）', async () => {
    const { pid, starttime } = await spawnLiveChild();
    try {
      await killProcessTree(pid);
      expect(isAlive(pid, starttime)).toBe(false);
    } finally {
      forceKillTree(pid);
    }
  });

  it('返回后整棵进程树必须已终止（父进程与孙进程都不存活）', async () => {
    const { parent, grandchild } = await spawnLiveTree();
    try {
      await killProcessTree(parent.pid);
      expect(isAlive(parent.pid, parent.starttime)).toBe(false);
      expect(isAlive(grandchild.pid, grandchild.starttime)).toBe(false);
    } finally {
      forceKillTree(parent.pid);
      try {
        process.kill(grandchild.pid, 'SIGKILL');
      } catch {}
    }
  });

  // 注意：不能用「裸 process.kill(pid, 0) 必须抛 ESRCH」作为死亡证据。
  // POSIX 下 detached 子进程被 SIGKILL 后会残留为僵尸，PID 保留到父进程 wait() 回收，
  // 而信号 0 对僵尸返回成功（不抛错），裸探测会把「已死」误判为「存活」。
  // 统一走判决模块 judgeProcessDeath（综合 Z/X 态、ESRCH、PID 复用指纹），可证伪。
  it('返回后目标进程必须不再存活（僵尸态按终止处理）', async () => {
    const { pid, starttime } = await spawnLiveChild();
    try {
      await killProcessTree(pid);
      expect(isAlive(pid, starttime)).toBe(false);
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

