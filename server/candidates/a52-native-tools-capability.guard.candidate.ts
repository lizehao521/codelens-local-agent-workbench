/**
 * A-52 红基线判据：native 通道「能力快照过期导致静默不发 tools」。
 *
 * 复现链（2026-12-03 实测，14/14 派单 toolCalls=0 的根因）：
 *   1. provider_capabilities 表为空时，resolveCapabilities('nvidia') 回落到静态
 *      nativeTools=false（注释：Nemotron 不稳定，强制 ReAct）。
 *   2. decide('native') 直接短路返回该快照，不探测、不纠正 → 通道标 native。
 *   3. buildChatBody 的 `caps?.nativeTools !== false` 不成立 → body 里没有 tools。
 *   4. 模型收不到工具定义 → 只会输出 "Let me read the file" 后 stop，toolCalls=0。
 *   5. decide('auto') 探测成功（tool_calls_returned）后，返回的仍是探测前快照
 *      → 同一 run 依然不发 tools，探测白做。
 *
 * 断言分两组：
 *   A. 显式 native 必须按用户意图发 tools（上游真拒绝时由 shouldDegrade 兜底降级）。
 *   B. probe supported 后必须返回 nativeTools=true 的能力，buildChatBody 必须带 tools。
 *   C. 反向护栏：react / unsupported 不得带 tools（防止修复过度放开）。
 */
import { describe, expect, it } from 'vitest';
import { ChannelRouter } from '../src/services/agent/channel-router.service.js';
import { buildChatBody } from '../src/providers/openai-compatible.adapter.js';
import type { ProviderCapabilities } from '../src/types/index.js';
import type { ProviderCapabilityRow, UpsertCapabilityInput } from '../src/services/memory/provider-capability.repository.js';

const MODEL = 'thinkingmachines/inkling-2-small';

class FakeCapabilityRepo {
  rows = new Map<string, ProviderCapabilityRow>();
  get(provider: string, model: string): ProviderCapabilityRow | undefined {
    return this.rows.get(`${provider}:${model}`);
  }
  upsert(input: UpsertCapabilityInput): void {
    this.rows.set(`${input.provider}:${input.model}`, {
      provider: input.provider,
      model: input.model,
      supports_function_calling:
        input.supportsFunctionCalling === null ? null : input.supportsFunctionCalling ? 1 : 0,
      probe_status: input.probeStatus,
      context_window: input.contextWindow ?? null,
      lightweight_model: input.lightweightModel ?? null,
      tool_choice_values_json: input.toolChoiceValues ? JSON.stringify(input.toolChoiceValues) : null,
      retain_reasoning_content: input.retainReasoningContent ? 1 : 0,
      require_tool_stream_flag: input.requireToolStreamFlag ? 1 : 0,
      explicit_parallel_tool_calls: input.explicitParallelToolCalls ? 1 : 0,
      probed_at: 1,
      notes: input.notes ?? null,
    });
  }
  list(): ProviderCapabilityRow[] {
    return [...this.rows.values()];
  }
}

function makeRouter(outcome: { status: 'supported'; evidence: 'tool_calls_returned' } | { status: 'unsupported'; evidence: 'text_response' }) {
  const repo = new FakeCapabilityRepo();
  const adapter = { probeToolSupport: async () => outcome };
  const router = new ChannelRouter(adapter as never, repo as never);
  return { router, repo };
}

const TOOL = {
  type: 'function' as const,
  function: {
    name: 'fs_read',
    description: '读取文件',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
};

const PARAMS = {
  baseUrl: 'https://integrate.api.nvidia.com',
  apiKey: 'k',
  model: MODEL,
  messages: [{ role: 'user' as const, content: '读文件' }],
  temperature: 0,
  maxTokens: 256,
  stream: false,
  tools: [TOOL],
  toolChoice: 'auto' as const,
  parallelToolCalls: false,
};

describe('A-52 显式 native 必须真正发出 tools', () => {
  it('decide("native") 对静态 nativeTools=false 的 provider 返回 nativeTools=true（尊重显式意图）', async () => {
    const { router } = makeRouter({ status: 'supported', evidence: 'tool_calls_returned' });
    const d = await router.decide('native', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    expect(d.channel).toBe('native');
    expect(d.capabilities.nativeTools).toBe(true);
  });

  it('显式 native 时 buildChatBody 必须带 tools 与 tool_choice', async () => {
    const { router } = makeRouter({ status: 'supported', evidence: 'tool_calls_returned' });
    const d = await router.decide('native', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    const body = buildChatBody(PARAMS, d.capabilities) as Record<string, unknown>;
    expect(body.tools).toEqual([TOOL]);
    expect(body.tool_choice).toBe('auto');
  });
});

describe('A-52 probe supported 后能力必须刷新（不得返回探测前快照）', () => {
  it('decide("auto") 探测通过后 capabilities.nativeTools=true', async () => {
    const { router } = makeRouter({ status: 'supported', evidence: 'tool_calls_returned' });
    const d = await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    expect(d.channel).toBe('native');
    expect(d.degraded).toBe(false);
    expect(d.capabilities.nativeTools).toBe(true);
  });

  it('auto 首跑（表为空）同一次 run 内 buildChatBody 就有 tools', async () => {
    const { router } = makeRouter({ status: 'supported', evidence: 'tool_calls_returned' });
    const d = await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    const body = buildChatBody(PARAMS, d.capabilities) as Record<string, unknown>;
    expect(body.tools).toBeDefined();
  });

  it('探测后能力表已写入 supported（下次 resolve 直接为 true）', async () => {
    const { router, repo } = makeRouter({ status: 'supported', evidence: 'tool_calls_returned' });
    await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    const row = repo.get('nvidia', MODEL);
    expect(row?.probe_status).toBe('supported');
    expect(router.resolveCapabilities('nvidia', MODEL).nativeTools).toBe(true);
  });
});

describe('A-52 反向护栏：不支持时不得带 tools', () => {
  it('decide("auto") 探测不支持 → react + degraded，且不带 tools', async () => {
    const { router } = makeRouter({ status: 'unsupported', evidence: 'text_response' });
    const d = await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    expect(d.channel).toBe('react');
    expect(d.degraded).toBe(true);
    const body = buildChatBody(PARAMS, d.capabilities) as Record<string, unknown>;
    expect(body.tools).toBeUndefined();
  });

  it('nativeTools=false 的能力对象绝不带 tools（buildChatBody 原有语义不变）', () => {
    const caps: ProviderCapabilities = {
      nativeTools: false,
      toolChoiceValues: ['auto'],
      contextWindow: 128000,
      retainReasoningContent: true,
      requireToolStreamFlag: false,
      explicitParallelToolCalls: false,
    };
    const body = buildChatBody(PARAMS, caps) as Record<string, unknown>;
    expect(body.tools).toBeUndefined();
  });
});

describe('A-53 双开复核 finding 固化（cached 字段保留 / unsupported 分支对称 / 降级措辞）', () => {
  it('cached 分支必须保留探测行的 contextWindow，不得被静态默认覆盖（A/B 一致指出）', async () => {
    const repo = new FakeCapabilityRepo();
    repo.upsert({
      provider: 'nvidia',
      model: MODEL,
      supportsFunctionCalling: true,
      probeStatus: 'supported',
      contextWindow: 200000,
      toolChoiceValues: ['auto'],
    });
    const router = new ChannelRouter(
      { probeToolSupport: async () => { throw new Error('cached 命中不应再探测'); } } as never,
      repo as never,
    );
    const d = await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    expect(d.channel).toBe('native');
    expect(d.capabilities.nativeTools).toBe(true);
    expect(d.capabilities.contextWindow).toBe(200000);
  });

  it('decide 的 unsupported 分支能力必须与 react 通道一致（nativeTools=false）', async () => {
    const { router } = makeRouter({ status: 'unsupported', evidence: 'text_response' });
    const d = await router.decide('auto', 'nvidia', MODEL, 'k', 'https://integrate.api.nvidia.com');
    expect(d.channel).toBe('react');
    expect(d.capabilities.nativeTools).toBe(false);
  });

  it('参数名在前的常见 400/422 措辞也判降级（A/B 指出正则漏判）', () => {
    expect(ChannelRouter.shouldDegrade(new Error('tools is not a valid parameter'))).toBe(true);
    expect(ChannelRouter.shouldDegrade(new Error("Unsupported parameter: 'tools'"))).toBe(true);
    expect(ChannelRouter.shouldDegrade(new Error('Invalid parameter: tools'))).toBe(true);
    expect(ChannelRouter.shouldDegrade(new Error('tools: unexpected field'))).toBe(true);
  });

  it('否定词在前的措辞与 tool_choice 被拒也判降级（双开复核第二轮）', () => {
    expect(ChannelRouter.shouldDegrade(new Error('This model does not support tool calling'))).toBe(true);
    expect(ChannelRouter.shouldDegrade(new Error('tool_choice is not supported'))).toBe(true);
  });

  it('结果层错误不得误判为通道降级（A31-A-3 反向护栏）', () => {
    expect(ChannelRouter.shouldDegrade(new Error('invalid tool_use_id: call_123'))).toBe(false);
    expect(ChannelRouter.shouldDegrade(new Error('function arguments must be valid JSON'))).toBe(false);
    expect(ChannelRouter.shouldDegrade(new Error('upstream timeout after 30s'))).toBe(false);
    expect(ChannelRouter.shouldDegrade(new Error('tool result references unknown call'))).toBe(false);
  });
});

describe('R9 截断窗外的工具参数拒绝仍可降级', () => {
  it('全量体命中粗判 → 稳定标记，shouldDegrade 认标记降级', async () => {
    const { looksLikeToolParamRejection } = await import('../src/providers/openai-compatible.adapter.js');
    // 措辞在第 600 字节之后：展示层截 500 时原文不可见
    const longBody = 'x'.repeat(600) + ' {"error":{"message":"tools is not a valid parameter"}}';
    expect(looksLikeToolParamRejection(longBody)).toBe(true);
    expect(ChannelRouter.shouldDegrade(new Error('上游（h）返回 HTTP 400 [tool-parameter-rejected]'))).toBe(true);
  });

  it('反向：纯结果层错误不打标、不降级', async () => {
    const { looksLikeToolParamRejection } = await import('../src/providers/openai-compatible.adapter.js');
    expect(looksLikeToolParamRejection('{"error":{"message":"invalid tool_use_id: call_1"}}')).toBe(false);
    expect(ChannelRouter.shouldDegrade(new Error('invalid tool_use_id: call_1'))).toBe(false);
  });
});
