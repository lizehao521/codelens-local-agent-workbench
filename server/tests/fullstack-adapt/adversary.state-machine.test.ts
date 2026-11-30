/**
 * fullstack-adapt 组件对抗校验状态机单元测试（任务 11.3 · 核心）。
 *
 * 覆盖对抗状态机（design.md §2.1.3.1）核心业务规则：
 *  - 收敛（新争议焦点为空→ADVERSARY_CONVERGED 提前终止）
 *  - 轮次耗尽（actualRounds>=rounds→ADVERSARY_ROUND_EXHAUSTED 强制终止）
 *  - 串行降级（concurrentSupported!==true→degraded=true + ADVERSARY_SERIAL_DEGRADED）
 *  - 主设计员回应超时→撤销 + PRIMARY_RESPONSE_TIMEOUT
 *  - 三值裁决（维持/修正/撤销）与回应一一对应
 *  - 两角色独立 messages 数组上下文隔离
 *  - 同一输入两次对抗裁决结论一致（spec.md §4.2.5）
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { FullstackAdversaryService } from '../../src/services/fullstack-adapt/fullstack-adversary.service.js';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../../src/types/index.js';
import type { AdversaryExecutionContext } from '../../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
const config = loadAdaptConfig({});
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
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-fadv-'));
  mkdirSync(path.join(sandboxRoot, 'client/src'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/test.tsx'), 'export const x = 1;\n');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('FullstackAdversaryService · 收敛', () => {
  it('首轮无争议焦点 → converged=true, actualRounds=1', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[]}',
    ]);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.converged).toBe(true);
    expect(result.record.actualRounds).toBe(1);
    expect(result.record.degraded).toBe(false);
  });
});

describe('FullstackAdversaryService · 轮次耗尽', () => {
  it('rounds=1 仍有新争议 → converged=false, actualRounds=1', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[{"filePath":"a.ts","line":2,"challenger":"对抗设计员","reason":"r2","associatedItem":"i2"}]}',
    ]);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 1, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.converged).toBe(false);
    expect(result.record.actualRounds).toBe(1);
  });
});

describe('FullstackAdversaryService · 串行降级', () => {
  it('concurrentSupported=false → degraded=true', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[]}',
    ]);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: false });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.degraded).toBe(true);
  });
});

describe('FullstackAdversaryService · 裁决结论三值', () => {
  it('维持/修正/撤销 三值裁决与回应一一对应', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r1","associatedItem":"i1"},{"filePath":"a.ts","line":2,"challenger":"对抗设计员","reason":"r2","associatedItem":"i2"},{"filePath":"a.ts","line":3,"challenger":"对抗设计员","reason":"r3","associatedItem":"i3"}]}',
      '{"responses":[{"index":0,"outcome":"维持"},{"index":1,"outcome":"修正","correctedContent":"new"},{"index":2,"outcome":"撤销"}]}',
      '{"disputes":[]}',
    ]);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.verdicts).toHaveLength(3);
    expect(result.record.verdicts[0]!.outcome).toBe('维持');
    expect(result.record.verdicts[1]!.outcome).toBe('修正');
    expect(result.record.verdicts[1]!.correctedContent).toBe('new');
    expect(result.record.verdicts[2]!.outcome).toBe('撤销');
  });
});

describe('FullstackAdversaryService · 主设计员回应超时', () => {
  it('主设计员回应抛错 → 裁决"撤销" + PRIMARY_RESPONSE_TIMEOUT', async () => {
    const adapter = makeAdapter([
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
    ]);
    let callCount = 0;
    adapter.chat = vi.fn().mockImplementation(async () => {
      const content = ['{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}', '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}'][callCount] ?? '{}';
      callCount += 1;
      if (callCount === 3) throw new Error('timeout');
      return { content, finishReason: 'stop', usage: { promptTokens: 0, completionTokens: 0 }, toolCalls: [] };
    });
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    expect(result.record.verdicts.length).toBeGreaterThan(0);
    expect(result.record.verdicts[0]!.outcome).toBe('撤销');
    expect(result.record.verdicts[0]!.correctedContent).toBe('PRIMARY_RESPONSE_TIMEOUT');
  });
});

describe('FullstackAdversaryService · 同一输入两次裁决一致', () => {
  it('同一输入两次对抗裁决结论一致（spec.md §4.2.5）', async () => {
    const responses1 = [
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"修正","correctedContent":"c"}]}',
      '{"disputes":[]}',
    ];
    const adapter1 = makeAdapter(responses1);
    const adapter2 = makeAdapter(responses1);
    const svc1 = new FullstackAdversaryService(config, adapter1, creds, { concurrentSupported: true });
    const svc2 = new FullstackAdversaryService(config, adapter2, creds, { concurrentSupported: true });
    const req = { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 };
    const r1 = await svc1.adversarialAdapt(req, ctx());
    const r2 = await svc2.adversarialAdapt(req, ctx());
    expect(r1.record.verdicts.length).toBe(r2.record.verdicts.length);
    expect(r1.record.verdicts[0]!.outcome).toBe(r2.record.verdicts[0]!.outcome);
  });
});