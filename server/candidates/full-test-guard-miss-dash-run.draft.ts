import { describe, expect, it } from 'vitest';
import { fullTestVerdict } from '../src/tools/builtin/full-test-policy.js';

describe('full test policy rejects full-suite invocations', () => {
  it('rejects node vitest.mjs invoked with --run', () => {
    expect(fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', '--run'])).not.toBeNull();
  });

  it('rejects npm run test:ci which runs the full suite', () => {
    expect(fullTestVerdict('npm', ['run', 'test:ci'])).not.toBeNull();
  });

  it('rejects vitest --run even when followed by other flags', () => {
    expect(fullTestVerdict('node', ['node_modules/vitest/vitest.mjs', '--run', '--reporter=dot'])).not.toBeNull();
  });
});
