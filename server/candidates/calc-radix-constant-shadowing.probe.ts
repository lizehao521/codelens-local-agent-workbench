import { evaluateExpression } from '../src/tools/builtin/expression-parser.js';

export async function runProbe(): Promise<void> {
  const evaluate = evaluateExpression as unknown as (expression: string, base?: number) => any;
  const r = evaluate('e', 16);
  const kind = r?.error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);

  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature,
    kind,
    ok: r?.ok ?? true,
    message: String(r?.error?.message ?? '').slice(0, 160),
  }));

  if (premature) process.exit(2);
}

runProbe();
