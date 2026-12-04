/**
 * A-53 红基线判据：收敛检测必须把「同一文件的分段续读」视为进展。
 *
 * 复现链（2026-12-03 双开复核 v1/v2 实测）：
 *   fs.read 的观测渲染上限 OBSERVATION_MAX_TOKENS=1000，219 行文件被切成
 *   lineStart=1 / 78 / 138 三段。三次调用的 resultSummary 逐字相同
 *   （"已读取 xxx（10324 字节，219 行）"），而 RoundSignature 只 hash
 *   name+status+resultSummary+errorCode，不含参数 → digest 三轮相同 →
 *   收敛检测在模型刚读完全文、还没输出结论时判 converged 直接终止。
 *
 * 断言：
 *   A. 同一工具、summary 相同、args 不同（续读）→ 不得收敛。
 *   B. 参数也完全相同（真空转）→ 仍然收敛（不削弱原有治空转能力）。
 *   C. digestToolArgs 对 key 顺序不敏感，对取值敏感。
 */
import { describe, expect, it } from 'vitest';
import {
  buildRoundSignature,
  ConvergenceDetector,
  digestToolArgs,
} from '../src/services/agent/convergence-detector.js';

function tool(name: string, summary: string, argsDigest?: string) {
  return { callId: `c-${Math.random()}`, name, status: 'success' as const, resultSummary: summary, errorCode: null, argsDigest };
}

const SUMMARY = '已读取 server/src/services/agent/channel-router.service.ts（10324 字节，219 行）';

describe('A-53 分段续读必须算进展', () => {
  it('同一文件 lineStart=1/78/138 三段续读（summary 相同、args 不同）不得判收敛', () => {
    const detector = new ConvergenceDetector(3);
    const state = (t: ReturnType<typeof tool>) => ({ tools: [t], fileChanges: [] });
    const verdicts = [
      ['{"path":"f.ts","lineStart":1}', 0],
      ['{"path":"f.ts","lineStart":78}', 0],
      ['{"path":"f.ts","lineStart":138}', 0],
    ].map(([args, offset]) => {
      const t = tool('fs.read', SUMMARY, args as string);
      return detector.record(buildRoundSignature(state(t), offset as number, 0));
    });
    expect(verdicts.every((v) => !v.converged)).toBe(true);
  });

  it('参数完全相同（真空转）第三轮仍然收敛', () => {
    const detector = new ConvergenceDetector(3);
    const t = tool('fs.read', SUMMARY, '{"path":"f.ts"}');
    const sig = buildRoundSignature({ tools: [t], fileChanges: [] }, 0, 0);
    expect(detector.record(sig).converged).toBe(false);
    expect(detector.record(sig).converged).toBe(false);
    expect(detector.record(sig).converged).toBe(true);
  });
});

describe('A-53 参数指纹稳定性', () => {
  it('key 顺序不同但内容相同 → 同一 digest（不会伪装成进展）', () => {
    expect(digestToolArgs({ a: 1, b: 2 })).toBe(digestToolArgs({ b: 2, a: 1 }));
  });

  it('lineStart 不同 → 不同 digest', () => {
    expect(digestToolArgs({ path: 'f.ts', lineStart: 1 })).not.toBe(
      digestToolArgs({ path: 'f.ts', lineStart: 78 }),
    );
  });

  it('字符串参数按原文 digest，不抛错', () => {
    expect(() => digestToolArgs('{"raw":true}')).not.toThrow();
  });
});

describe('A-53 无参数记录的旧数据向后兼容', () => {
  it('argsDigest 缺失时按空串参与签名，不崩', () => {
    const t = tool('fs.read', SUMMARY);
    const sig = buildRoundSignature({ tools: [t], fileChanges: [] }, 0, 0);
    expect(sig.resultDigest).toBeTruthy();
  });
});
