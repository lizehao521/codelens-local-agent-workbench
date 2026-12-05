/**
 * unexec-third-state 判据：UNEXEC 必须是第三态，不与 FAIL / PASS 混桶。
 * 反向：有 FAIL 时不得降级成 2；无 UNEXEC 时不得升成 2；结论行不得把 UNEXEC 说成通过/失败。
 */
import { describe, expect, it } from 'vitest';
import { exitCodeOf, verdictLine } from '../../scripts/lib/fence-verdict.mjs';

describe('围栏三态裁决（PASS / FAIL / UNEXEC）', () => {
  it('三态各自映射到 0 / 1 / 2', () => {
    expect(exitCodeOf({ hasFail: false, hasUnexec: false })).toBe(0);
    expect(exitCodeOf({ hasFail: true, hasUnexec: false })).toBe(1);
    expect(exitCodeOf({ hasFail: false, hasUnexec: true })).toBe(2);
  });

  it('FAIL 优先于 UNEXEC，不被第三态掩盖', () => {
    expect(exitCodeOf({ hasFail: true, hasUnexec: true })).toBe(1);
  });

  it('结论行不得把 UNEXEC 说成通过或失败', () => {
    expect(verdictLine(2)).toContain('未完成');
    expect(verdictLine(2)).toContain('不是通过也不是失败');
    expect(verdictLine(2)).not.toContain('围栏通过');
    expect(verdictLine(0)).toContain('围栏通过');
    expect(verdictLine(1)).toContain('未通过');
  });
});
