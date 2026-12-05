/**
 * 判据候选（promote 到 CI）：进程死亡判决模块的行为守卫。
 *
 * 背景：kill-process-tree 测试阻塞点的根因是「信号 0 预判进程死亡」在
 * SIGKILL 异步投递与僵尸态两个边界上都会误判。修复把判定收敛到纯函数判决模块
 * judgeProcessDeath。本判据写真锁住其关键行为，防止回潮成裸信号 0 探测。
 *
 * 可证伪：每条断言都对应一个真实边界；若判决模块退回「信号 0 即判活」，
 * 僵尸态/ESRCH/PID 复用等用例必红。
 */
import { describe, expect, it } from 'vitest';
import {
  judgeProcessDeath,
  type ProcessDeathVerdictKind,
} from '../src/tools/builtin/process-death-verdict.js';
import {
  getProcessDeathConfig,
  PROCESS_DEATH_CONFIG_DEFAULTS,
} from '../src/tools/builtin/process-death-config.js';

type Case = { name: string; ev: Parameters<typeof judgeProcessDeath>[0]; kind: ProcessDeathVerdictKind; terminated: boolean };

const GUARD_CASES: Case[] = [
  { name: '僵尸态 Z 必须判终止（否则信号 0 误判回潮）', ev: { signalOk: true, state: 'Z' }, kind: 'zombie', terminated: true },
  { name: '死亡态 X 判终止', ev: { signalOk: true, state: 'X' }, kind: 'dead-state', terminated: true },
  { name: 'ESRCH（信号 0 抛错）判终止', ev: { signalOk: false, state: 'S' }, kind: 'signal-dead', terminated: true },
  { name: 'PID 复用（starttime 变化）判终止，且优先于 Z 态', ev: { signalOk: true, state: 'Z', expectedStarttime: '1', currentStarttime: '2' }, kind: 'pid-reused', terminated: true },
  { name: 'R 态 + 信号成功必须判存活（可证伪锚点）', ev: { signalOk: true, state: 'R' }, kind: 'alive', terminated: false },
  { name: 'S 态 + 信号成功必须判存活', ev: { signalOk: true, state: 'S' }, kind: 'alive', terminated: false },
];

describe('进程死亡判决守卫（判据）', () => {
  for (const c of GUARD_CASES) {
    it(c.name, () => {
      const v = judgeProcessDeath(c.ev);
      expect(v.kind).toBe(c.kind);
      expect(v.terminated).toBe(c.terminated);
    });
  }

  it('治理配置默认值为 1s / 10ms / 复用校验开', () => {
    delete process.env.RSI_KILLPT_DEATH_WAIT_MS;
    delete process.env.RSI_KILLPT_POLL_STEP_MS;
    delete process.env.RSI_KILLPT_PID_REUSE_GUARD;
    const cfg = getProcessDeathConfig();
    expect(cfg.deathWaitMs).toBe(PROCESS_DEATH_CONFIG_DEFAULTS.deathWaitMs);
    expect(cfg.pollStepMs).toBe(PROCESS_DEATH_CONFIG_DEFAULTS.pollStepMs);
    expect(cfg.pidReuseGuard).toBe(true);
  });
});
