import { describe, expect, it } from 'vitest';
import {
  judgeProcessDeath,
  type ProcessDeathEvidence,
  type ProcessDeathVerdictKind,
} from '../../src/tools/builtin/process-death-verdict.js';
import { getProcessDeathConfig, PROCESS_DEATH_CONFIG_DEFAULTS } from '../../src/tools/builtin/process-death-config.js';

/** 每条用例：输入事实 → 期望 verdict kind + terminated。 */
const CASES: Array<{ name: string; ev: ProcessDeathEvidence; kind: ProcessDeathVerdictKind; terminated: boolean }> = [
  {
    name: '/proc 不可读 + 信号 ESRCH → not-found',
    ev: { signalOk: false, state: undefined },
    kind: 'not-found', terminated: true,
  },
  {
    name: 'PID 复用（starttime 变化）→ pid-reused，即使 state=Z 也优先',
    ev: { signalOk: true, state: 'Z', expectedStarttime: '100', currentStarttime: '999' },
    kind: 'pid-reused', terminated: true,
  },
  {
    name: '僵尸态 Z → zombie',
    ev: { signalOk: true, state: 'Z' },
    kind: 'zombie', terminated: true,
  },
  {
    name: '死亡态 X → dead-state',
    ev: { signalOk: true, state: 'X' },
    kind: 'dead-state', terminated: true,
  },
  {
    name: '死亡态 x → dead-state',
    ev: { signalOk: true, state: 'x' },
    kind: 'dead-state', terminated: true,
  },
  {
    name: '信号 0 ESRCH + state=S（竞态边界）→ signal-dead',
    ev: { signalOk: false, state: 'S' },
    kind: 'signal-dead', terminated: true,
  },
  {
    name: 'R 态 + 信号成功 → alive（真活着，必须可证伪）',
    ev: { signalOk: true, state: 'R' },
    kind: 'alive', terminated: false,
  },
  {
    name: 'S 态 + 信号成功 → alive',
    ev: { signalOk: true, state: 'S' },
    kind: 'alive', terminated: false,
  },
  {
    name: 'D 态（不可中断睡眠）+ 信号成功 → alive',
    ev: { signalOk: true, state: 'D' },
    kind: 'alive', terminated: false,
  },
  {
    name: '非 Linux（state 缺省）+ 信号成功 → alive',
    ev: { signalOk: true },
    kind: 'alive', terminated: false,
  },
  {
    name: 'starttime 一致（未复用）+ Z → zombie',
    ev: { signalOk: true, state: 'Z', expectedStarttime: '100', currentStarttime: '100' },
    kind: 'zombie', terminated: true,
  },
];

describe('judgeProcessDeath：信号预判僵尸的结构化判决', () => {
  for (const c of CASES) {
    it(`${c.name}`, () => {
      const v = judgeProcessDeath(c.ev);
      expect(v.kind).toBe(c.kind);
      expect(v.terminated).toBe(c.terminated);
      expect(v.detail.length).toBeGreaterThan(0);
    });
  }

  it('可证伪：把「R 态存活」误判为终止的反向断言必失败', () => {
    const alive = judgeProcessDeath({ signalOk: true, state: 'R' });
    // 变异验证：若判决把 R 态判成已终止，这条断言会红
    expect(alive.terminated).toBe(false);
    expect(alive.kind).toBe('alive');
  });
});

describe('getProcessDeathConfig：治理配置项', () => {
  const saved = { ...process.env };
  function clear(): void {
    delete process.env.RSI_KILLPT_DEATH_WAIT_MS;
    delete process.env.RSI_KILLPT_POLL_STEP_MS;
    delete process.env.RSI_KILLPT_PID_REUSE_GUARD;
  }

  it('默认值与治理方案一致（1s / 10ms / 复用校验开）', () => {
    clear();
    const cfg = getProcessDeathConfig();
    expect(cfg.deathWaitMs).toBe(PROCESS_DEATH_CONFIG_DEFAULTS.deathWaitMs);
    expect(cfg.pollStepMs).toBe(PROCESS_DEATH_CONFIG_DEFAULTS.pollStepMs);
    expect(cfg.pidReuseGuard).toBe(true);
  });

  it('环境变量覆盖生效', () => {
    clear();
    process.env.RSI_KILLPT_DEATH_WAIT_MS = '2500';
    process.env.RSI_KILLPT_POLL_STEP_MS = '20';
    process.env.RSI_KILLPT_PID_REUSE_GUARD = 'false';
    const cfg = getProcessDeathConfig();
    expect(cfg.deathWaitMs).toBe(2500);
    expect(cfg.pollStepMs).toBe(20);
    expect(cfg.pidReuseGuard).toBe(false);
  });

  it('越界值被钳制，不会误配卡死', () => {
    clear();
    process.env.RSI_KILLPT_DEATH_WAIT_MS = '999999';
    process.env.RSI_KILLPT_POLL_STEP_MS = '0';
    const cfg = getProcessDeathConfig();
    expect(cfg.deathWaitMs).toBeLessThanOrEqual(30_000);
    expect(cfg.pollStepMs).toBeGreaterThanOrEqual(1);
  });

  // 还原 env，避免污染同 worker 其它测试
  it('清理环境', () => {
    process.env = saved;
    expect(true).toBe(true);
  });
});
