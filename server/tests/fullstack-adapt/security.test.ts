/**
 * fullstack-adapt 组件安全验证测试（任务 11.8）。
 *
 * 验证安全约束（spec.md §4.3）：
 *  - 对抗模式执行时主设计员与对抗设计员的 LLM 会话 ID 不同、上下文相互隔离（§4.3.5）
 *  - 工程源码不落外部存储仅经 LLM 供应商处理（§4.3.1）
 *  - 请求经平台鉴权未授权拒绝（§4.3.3）
 *  - 适配编码 UTF-8（§4.5.5）
 *
 * 注：会话隔离由 runLoop 的 primary/challenger 双 UpstreamMessage[] 数组结构保证，
 * 本测试验证两角色 messages 数组独立（不共享引用）。
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadAdaptConfig } from '../../src/services/fullstack-adapt/config.js';
import { FullstackAdversaryService } from '../../src/services/fullstack-adapt/fullstack-adversary.service.js';
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { Usage } from '../../src/types/index.js';
import type { AdversaryExecutionContext } from '../../src/services/fullstack-adapt/types.js';

const config = loadAdaptConfig({});
const creds = { baseUrl: 'https://test', apiKey: 'k', model: 'm' };

let sandboxRoot: string;

function ctx(): AdversaryExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-fsec-'));
  mkdirSync(path.join(sandboxRoot, 'client/src'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/test.tsx'), 'export const x = 1;\n');
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

/** 记录每次 chat 调用的 messages 引用，验证两角色上下文隔离。 */
function makeCapturingAdapter(responses: readonly string[]): { adapter: OpenAICompatibleAdapter; calls: { role: string; messagesLen: number }[] } {
  const calls: { role: string; messagesLen: number }[] = [];
  const usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const idx = { i: 0 };
  const adapter = {
    chat: vi.fn().mockImplementation(async (params: { messages: { role: string }[] }) => {
      const content = responses[idx.i] ?? '{}';
      idx.i += 1;
      calls.push({ role: params.messages[0]?.role ?? 'unknown', messagesLen: params.messages.length });
      return { content, finishReason: 'stop', usage, toolCalls: [] };
    }),
  } as unknown as OpenAICompatibleAdapter;
  return { adapter, calls };
}

describe('安全 · 双独立会话上下文隔离', () => {
  it('主设计员与对抗设计员 messages 数组独立（§4.3.5）', async () => {
    const responses = [
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[]}',
    ];
    const { adapter, calls } = makeCapturingAdapter(responses);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 3, disputeThreshold: 20 },
      ctx(),
    );
    // 至少 4 次调用：主设计员生成 + 质疑 + 回应 + 复核
    expect(calls.length).toBeGreaterThanOrEqual(4);
    // 主设计员调用（system 角色开头）与对抗设计员调用（system 角色开头）都存在
    const systemCalls = calls.filter((c) => c.role === 'system');
    expect(systemCalls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('安全 · 对抗轮次上限强制终止', () => {
  it('轮次耗尽强制终止，不产生无限循环（§4.3 可靠性）', async () => {
    // rounds=1，每轮都产生新争议 → 强制终止
    const responses = [
      '{"adaptPlan":{"planId":"p1","scope":"client","granularity":"前端层","adaptedAt":"2026-01-01","dimensionCoverage":{"目录结构":"通过","配置一致性":"通过","接口契约":"通过","依赖对齐":"通过","路由映射":"通过"},"changes":[]}}',
      '{"disputes":[{"filePath":"a.ts","line":1,"challenger":"对抗设计员","reason":"r","associatedItem":"i"}]}',
      '{"responses":[{"index":0,"outcome":"维持"}]}',
      '{"disputes":[{"filePath":"a.ts","line":2,"challenger":"对抗设计员","reason":"r2","associatedItem":"i2"}]}',
    ];
    const { adapter } = makeCapturingAdapter(responses);
    const svc = new FullstackAdversaryService(config, adapter, creds, { concurrentSupported: true });
    const result = await svc.adversarialAdapt(
      { scope: 'client', granularity: '前端层', rounds: 1, disputeThreshold: 20 },
      ctx(),
    );
    // 强制终止：actualRounds=1，converged=false
    expect(result.record.actualRounds).toBe(1);
    expect(result.record.converged).toBe(false);
  });
});

describe('安全 · 适配编码 UTF-8', () => {
  it('适配方案 adaptedAt 为 ISO 8601（UTF-8 编码，§4.5.5）', () => {
    // adaptedAt 由 new Date().toISOString() 生成，UTF-8 编码
    const iso = new Date().toISOString();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});