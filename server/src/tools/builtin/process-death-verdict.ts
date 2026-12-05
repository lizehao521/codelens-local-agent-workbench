/**
 * 进程死亡判决模块：把「信号 0 + /proc 进程状态」的启发式预判收敛到一处。
 *
 * ── 为什么需要独立的判决模块 ─────────────────────────────────
 * 信号 0（kill(pid, 0)）在 POSIX 下无法单独判定进程是否终止，有两个边界误判：
 *   1. SIGKILL 异步投递：kill 返回瞬间目标可能仍是 R/S，信号 0 报「存活」；
 *   2. 僵尸态：进程已死但父进程未 wait()，PID 保留，信号 0 仍报「存活」。
 * 此外，PID 可能在观测窗口内被内核复用给新进程，此时「按 PID 判活」会张冠李戴。
 *
 * 本模块把这些判定规则做成纯函数判决：输入一组可观测事实（信号 0 结果、
 * /proc state、starttime 身份指纹），输出结构化 verdict。不读文件、不发信号，
 * 便于单测与可证伪验证。采集事实的副作用留在调用方（测试辅助函数）。
 *
 * 判定优先级（从最确定到最不确定）：
 *   not-found  > pid-reused > zombie > dead-state > signal-dead > alive
 */

/** 终止态：Z=僵尸，X/x=死亡。 */
export const DEAD_STATES = new Set(['Z', 'X', 'x']);

export type ProcessDeathVerdictKind =
  /** /proc 读不到该 pid（进程已消失或从未存在）→ 已终止 */
  | 'not-found'
  /** PID 被复用：starttime 与登记时不一致 → 原进程已终止（当前 PID 属他人） */
  | 'pid-reused'
  /** 僵尸态：已终止，仅等待父进程 wait 回收 */
  | 'zombie'
  /** X/x 死亡态 → 已终止 */
  | 'dead-state'
  /** 信号 0 抛 ESRCH → 内核已无此 PID → 已终止 */
  | 'signal-dead'
  /** 存活：R/S/D 等且信号 0 成功 */
  | 'alive';

export interface ProcessDeathVerdict {
  /** 是否判定为「已终止」——调用方据此决定断言 true/false。 */
  readonly terminated: boolean;
  readonly kind: ProcessDeathVerdictKind;
  readonly detail: string;
}

/** 判决输入：全部是可观测事实，副作用采集在调用方完成。 */
export interface ProcessDeathEvidence {
  /** 信号 0 探测：true=成功（PID 存在），false=抛 ESRCH。 */
  readonly signalOk: boolean;
  /**
   * /proc/<pid>/stat 的 state 字段；undefined 表示不可读（非 Linux 或进程消失）。
   * 非 Linux 平台应传 undefined，判决退化为仅看信号 0。
   */
  readonly state?: string;
  /** 登记时记录的 starttime（PID 身份指纹）；未提供则跳过复用校验。 */
  readonly expectedStarttime?: string;
  /** 当前读到的 starttime；与 expectedStarttime 不一致判为 PID 复用。 */
  readonly currentStarttime?: string;
}

/**
 * 对一组可观测事实判决「目标进程是否已终止」。
 * 纯函数：不读文件、不发信号、不依赖平台，便于穷举单测。
 */
export function judgeProcessDeath(e: ProcessDeathEvidence): ProcessDeathVerdict {
  // 1) /proc 明确读不到 → 进程已消失（最确定）
  if (e.state === undefined && e.signalOk === false) {
    return { terminated: true, kind: 'not-found', detail: '/proc 不可读且信号 0 抛 ESRCH' };
  }

  // 2) PID 复用：身份指纹变化 → 原进程已终止
  if (e.expectedStarttime !== undefined && e.currentStarttime !== undefined
      && e.expectedStarttime !== e.currentStarttime) {
    return {
      terminated: true,
      kind: 'pid-reused',
      detail: `starttime 变化 ${e.expectedStarttime}→${e.currentStarttime}，原 PID 已复用`,
    };
  }

  // 3) 僵尸态：已终止，仅待回收
  if (e.state === 'Z') {
    return { terminated: true, kind: 'zombie', detail: 'state=Z（僵尸），已终止待 wait' };
  }

  // 4) X/x 死亡态
  if (e.state === 'X' || e.state === 'x') {
    return { terminated: true, kind: 'dead-state', detail: `state=${e.state}，内核已标记死亡` };
  }

  // 5) 信号 0 抛 ESRCH → 内核无此 PID
  if (e.signalOk === false) {
    return { terminated: true, kind: 'signal-dead', detail: '信号 0 抛 ESRCH' };
  }

  // 6) 其余（R/S/D/…）且信号 0 成功 → 存活
  return { terminated: false, kind: 'alive', detail: `state=${e.state ?? 'n/a'} 且信号 0 成功` };
}
