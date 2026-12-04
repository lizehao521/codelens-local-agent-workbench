/**
 * 杀整棵进程树（test.run / type.check / sys.exec 共用）。
 *
 * ── 为什么收在一处 ────────────────────────────────────────
 * 三份副本原本各有微小差异（有的传 `number | undefined`，有的带 `windowsHide`，
 * 有的在 taskkill 失败时退化为杀父进程）。差异本身不是问题，"分头演进"才是：
 * 一旦某个工具补上 `windowsHide: true`，另一个就可能在 CI 上闪出黑窗；
 * 一旦某处漏了 `undefined` 判空，`String(undefined)` 会变成一次无意义的 taskkill。
 *
 * 语义：POSIX 杀进程组（负数 pid），Windows 用 `taskkill /T /F`。
 * 全部失败路径都静默——调用点通常在超时/中止分支上，此时已经要返回结果了，
 * 清理失败不该把真实错误盖掉。
 *
 * ── 返回时必须「已终止」（2026-11 修）──────────────────────
 * 原实现 `spawn('taskkill', …)` 之后只挂了一个 `error` 回调就 `return`：
 * Windows 上 taskkill 进程还在跑，函数已经按「已清理」交回控制权，
 * 调用点随即删工作区/复用端口，于是 EBUSY、EADDRINUSE 接踵而来。
 * 现在改为 `spawnSync` + 死亡确认轮询：函数返回时用信号 0 探测目标 pid
 * 必须得到 ESRCH，与 POSIX 分支「kill 返回即已投递」的时序对齐。
 * 代价是中止分支上多阻塞几十毫秒——换来的正是「返回即已清理」这个契约。
 */

import { spawnSync } from 'node:child_process';

/** taskkill 最长等待：够覆盖较深的进程树，又不至于把中止分支拖住太久。 */
const TASKKILL_TIMEOUT_MS = 5000;
/** 死亡确认轮询上限：taskkill 退出后进程表偶尔差一拍才刷新。 */
const DEATH_POLL_TIMEOUT_MS = 1500;
/** 轮询步长。 */
const DEATH_POLL_STEP_MS = 25;

/** 同步睡眠：Atomics.wait 在 Node 主线程可用，且不像忙等那样吃满 CPU。 */
function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      /* 兜底忙等：环境不支持 SharedArrayBuffer 时才会走到 */
    }
  }
}

/** 信号 0 探测：只有 ESRCH 才算「确实不在了」，EPERM 之类仍按存活处理。 */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** 等到进程消失；超时仍存活则返回 false（不抛错，失败保持静默）。 */
function waitForDeath(pid: number, timeoutMs: number): boolean {
  const deadline = Date.now() + timeoutMs;
  while (isAlive(pid)) {
    if (Date.now() >= deadline) return false;
    sleepSync(DEATH_POLL_STEP_MS);
  }
  return true;
}

/** 退化为杀单进程（至少不会继续写管道）。 */
function killSelf(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // 进程已退出
  }
}

/** Windows：同步杀整棵树，并在返回前确认父进程已被终止。 */
function killWindowsTree(pid: number): void {
  try {
    const result = spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: TASKKILL_TIMEOUT_MS,
    });
    // 树杀失败（PID 已消失、权限不足、taskkill 不可用）：退化为杀父进程
    if (result.error !== undefined || result.status !== 0) killSelf(pid);
  } catch {
    killSelf(pid);
  }
  // taskkill 退出不代表进程表已刷新，确认一次再交回控制权
  if (!waitForDeath(pid, DEATH_POLL_TIMEOUT_MS)) {
    killSelf(pid);
    waitForDeath(pid, DEATH_POLL_TIMEOUT_MS);
  }
}

export function killProcessTree(pid: number | undefined): void {
  if (pid === undefined) return;

  if (process.platform === 'win32') {
    killWindowsTree(pid);
    return;
  }

  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // 进程组已不存在：退化为杀单进程
    killSelf(pid);
  }
}