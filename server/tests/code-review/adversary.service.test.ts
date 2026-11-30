/**
 * code-review 组件对抗校验编排服务单元测试（任务 11.2）。
 *
 * 覆盖核心业务规则：
 *  - 收敛标记 CONVERGED（首轮无争议焦点 → converged=true）
 *  - 轮次耗尽标记 ROUND_EXHAUSTED（rounds=1 仍有新争议 → converged=false）
 *  - 串行降级标记 SERIAL_DEGRADED（concurrentSupported=false → degraded=true）
 *  - 裁决结论三值（维持/修正/撤销）
 *  - 主审查员回应超时 → 裁决"撤销" + PRIMARY_RESPONSE_TIMEOUT
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AdversaryService } from '../../src/services/code-review/adversary.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../../src/types/index.js';
import type { AdversaryExecutionContext } from '../../src/services/code-review/types.js';

let db: Db;
let sandboxRoot: string;
const config = loadReviewConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };

function ctx(): AdversaryExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeAdapter(responses: readonly string[]): OpenAICompatibleAdapter {
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const idx = { i: 0 };
  return {
    chat: vi.fn().mockImplementation(async () => {
      const content = responses[idx.i] ?? '{}';
      idx.i += 1;
      return { content, finishReason: 'stop', usage, toolCalls: [] };
    }),
  } as unknown as OpenAICompatibleAdapter;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-adv-'));
  writeFileSync(path.join(sandboxRoot, 'test.ts'), 'export const x = 1;\n');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('AdversaryService · 收敛', () => {
  it('首轮无争议焦点 → converged=true, actualRounds=1', async () => {
    const adapter = makeAdapter([
      '{"issues":[]}',
      '{"disputes":[]}',
    ]);
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialReview(
      { scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.converged).toBe(true);
    expect(result.record.actualRounds).toBe(1);
    expect(result.record.degraded).toBe(false);
  });
});

describe('AdversaryService · 轮次耗尽', () => {
  it('rounds=1 仍有新争议 → converged=false, actualRounds=1', async () => {
    const adapter = makeAdapter([
      '{"issues":[]}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗审查员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[{"filePath":"a.ts","line":2,"challenger":"对抗审查员","reason":"r2","associatedItem":"i2"}]}',
    ]);
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialReview(
      { scope: 'test.ts', granularity: '文件级', rounds: 1, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.converged).toBe(false);
    expect(result.record.actualRounds).toBe(1);
  });
});

describe('AdversaryService · 串行降级', () => {
  it('concurrentSupported=false → degraded=true', async () => {
    const adapter = makeAdapter(['{"issues":[]}', '{"disputes":[]}']);
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: false });
    const result = await svc.adversarialReview(
      { scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.degraded).toBe(true);
  });
});

describe('AdversaryService · 裁决结论三值', () => {
  it('维持/修正/撤销 三值裁决', async () => {
    const adapter = makeAdapter([
      '{"issues":[]}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗审查员","reason":"r1","associatedItem":"i1"},{"filePath":"a.ts","line":2,"challenger":"对抗审查员","reason":"r2","associatedItem":"i2"},{"filePath":"a.ts","line":3,"challenger":"对抗审查员","reason":"r3","associatedItem":"i3"}]}',
      '{"responses":[{"index":0,"outcome":"维持"},{"index":1,"outcome":"修正","correctedContent":"new"},{"index":2,"outcome":"撤销"}]}',
      '{"disputes":[]}',
    ]);
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialReview(
      { scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.verdicts).toHaveLength(3);
    expect(result.record.verdicts[0]!.outcome).toBe('维持');
    expect(result.record.verdicts[1]!.outcome).toBe('修正');
    expect(result.record.verdicts[1]!.correctedContent).toBe('new');
    expect(result.record.verdicts[2]!.outcome).toBe('撤销');
  });
});

describe('AdversaryService · 主审查员回应超时', () => {
  it('主审查员回应抛错 → 裁决"撤销" + PRIMARY_RESPONSE_TIMEOUT', async () => {
    const adapter = makeAdapter([
      '{"issues":[]}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗审查员","reason":"r","associatedItem":"i"}]}',
    ]);
    let callCount = 0;
    adapter.chat = vi.fn().mockImplementation(async () => {
      const content = ['{"issues":[]}', '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗审查员","reason":"r","associatedItem":"i"}]}'][callCount] ?? '{}';
      callCount += 1;
      if (callCount === 3) throw new Error('timeout');
      return { content, finishReason: 'stop', usage: { promptTokens: 0, completionTokens: 0 }, toolCalls: [] };
    });
    const svc = new AdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialReview(
      { scope: 'test.ts', granularity: '文件级', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.verdicts.length).toBeGreaterThan(0);
    expect(result.record.verdicts[0]!.outcome).toBe('撤销');
    expect(result.record.verdicts[0]!.correctedContent).toBe('PRIMARY_RESPONSE_TIMEOUT');
  });
});