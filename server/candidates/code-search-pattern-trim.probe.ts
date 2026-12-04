import { codeSearchTool } from '../src/tools/builtin/code-search.tool.js';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import * as path from 'node:path';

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
// code.search 的 path 参数要求目录（传文件会被前置校验以 invalid_args 拦截），
// 因此先建临时目录、把样本文件写入其中，再以目录相对路径调用。
const dir = path.join(process.cwd(), `probe-dir-${Date.now()}-${Math.random().toString(16).slice(2)}`);
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, 'sample.txt'), '    return indentedmarker;\n');
const r = await codeSearchTool.handler!(
  { pattern: '    return', path: path.relative(process.cwd(), dir) },
  ctx,
);
rmSync(dir, { recursive: true, force: true });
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
