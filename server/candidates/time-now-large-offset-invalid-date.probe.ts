import { timeNowTool } from '../src/tools/builtin/time-now.tool.js';

export async function runProbe(): Promise<void> {
  const ctx = {
    sessionId: 's',
    toolCallId: 't',
    callId: 'c',
    iteration: 1,
    sandboxRoot: process.cwd(),
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
  let kind = 'ok';
  let ok = false;
  let message = '';
  let reached = false;
  try {
    const r = await timeNowTool.handler!({ from: '+275760-09-13', offsetDays: 1 }, ctx);
    kind = r.error?.kind ?? 'ok';
    ok = r.ok === true;
    message = String(r.error?.message ?? '').slice(0, 160);
    const data = r.data as { epochMs?: unknown; iso?: unknown } | undefined;
    if (!r.ok) {
      // 错误回执到达行为层（非前置校验拦截）即算到达。
      reached = !['invalid_args', 'security', 'not_found'].includes(kind);
    } else {
      // 缺陷形态：报成功却给出 NaN epochMs / Invalid Date。
      reached = !Number.isFinite(Number(data?.epochMs)) || String(data?.iso) === 'Invalid Date';
    }
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    // 靶子内部抛未捕获异常正是本题缺陷行为本身（溢出 → RangeError: Invalid time value）。
    reached = /RangeError|Invalid time value/.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  }
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: reached,
    kind,
    ok,
    message,
  }));
  if (!reached) process.exit(2);
}

runProbe();
