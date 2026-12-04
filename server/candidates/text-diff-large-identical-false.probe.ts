import { textDiffTool } from '../src/tools/builtin/text-diff.tool.js';

function buildLargeIdenticalText(): string {
  return Array.from({ length: 3000 }, (_, index) => `line-${index}`).join('\n');
}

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
  const text = buildLargeIdenticalText();
  const r = await textDiffTool.handler!({ left: text, right: text }, ctx);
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
