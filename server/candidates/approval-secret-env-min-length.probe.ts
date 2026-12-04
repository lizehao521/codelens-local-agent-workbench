import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { resolveApprovalSecret } from '../src/utils/approval-secret.js';

export async function runProbe(): Promise<void> {
  const dataDir = mkdtempSync(join(process.cwd(), 'probe-approval-secret-'));

  try {
    let value: string | undefined;
    let source: string | undefined;
    let error: unknown;

    try {
      const result = resolveApprovalSecret('abc', dataDir) as {
        value?: string;
        source?: string;
      };
      value = result?.value;
      source = result?.source;
    } catch (caught) {
      error = caught;
    }

    const kind = error
      ? 'error'
      : value === 'abc'
        ? 'weak-env-secret-accepted'
        : 'ok';

    const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);

    console.log(
      'PROBE_RESULT=' +
        JSON.stringify({
          reachedBehavior: !premature,
          kind,
          ok: !error,
          message: String(
            error instanceof Error
              ? error.message
              : `source=${String(source)} valueLength=${String(value?.length)}`,
          ).slice(0, 160),
        }),
    );

    if (premature) process.exit(2);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
}

runProbe();
