import { sysExecTool } from '../src/tools/builtin/sys-exec.tool.js';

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
  // 白名单只允许 git/node：用 node 产生足够大的输出以触及截断标记路径
  const r = await sysExecTool.handler!(
    { command: 'node', args: ['-e', 'process.stdout.write("x".repeat(4000))'] },
    ctx,
  );
  const kind = r.error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok: r.ok,
    message: String(r.error?.message ?? '').slice(0, 160),
  }));
  if (premature) process.exit(2);
}
runProbe();
