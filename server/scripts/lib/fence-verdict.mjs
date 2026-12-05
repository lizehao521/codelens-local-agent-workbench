/**
 * 围栏三态裁决：PASS / FAIL / UNEXEC 必须能分开（宣言 C4：UNEXEC 既不是通过也不是失败）。
 * 「没跑到」并进 FAIL 桶，归因只能按 FAIL 往下猜；三者必须机械可分。
 * 优先级：FAIL > UNEXEC > PASS。退出码 0/1/2 与围栏既有「2=前置不可得」同口径。
 */
export function exitCodeOf({ hasFail, hasUnexec }) {
  if (hasFail) return 1;
  if (hasUnexec) return 2;
  return 0;
}

export function verdictLine(code) {
  if (code === 1) return '结论：围栏未通过 —— 这次不构成一次升级。';
  if (code === 2) return '结论：围栏未完成 —— 有步骤未执行（UNEXEC），不是通过也不是失败。';
  return '结论：围栏通过。';
}
