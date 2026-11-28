/**
 * Channel router (AC-01): capability probing (per provider+model, cached in
 * provider_capabilities), channel selection, and runtime degradation.
 *
 * Probe lifecycle: cached row wins → otherwise probe with a fake tool → persist
 * three-state outcome (supported / unsupported / failed). `failed` is NOT cached
 * as unsupported: a network blip must not permanently downgrade a model.
 */

import type { OpenAICompatibleAdapter, ProbeOutcome } from '../../providers/openai-compatible.adapter.js';
import { capabilitiesFor } from '../../providers/capabilities.js';
import type { ProviderCapabilities } from '../../types/index.js';
import type { ProviderCapabilityRepository } from '../memory/provider-capability.repository.js';

export type ChannelMode = 'auto' | 'native' | 'react';
export type Channel = 'native' | 'react';

export interface ChannelDecision {
  channel: Channel;
  degraded: boolean;
  degradedReason: string | null;
  capabilities: ProviderCapabilities;
}

export class ChannelRouter {
  constructor(
    private readonly adapter: OpenAICompatibleAdapter,
    private readonly capabilities: ProviderCapabilityRepository,
  ) {}

  /** Static capabilities merged with any probed row (probe wins). */
  resolveCapabilities(provider: string, model: string): ProviderCapabilities {
    const base = capabilitiesFor(provider);
    const row = this.capabilities.get(provider, model);
    if (!row) return base;
    let toolChoiceValues = base.toolChoiceValues;
    if (row.tool_choice_values_json) {
      try {
        toolChoiceValues = JSON.parse(row.tool_choice_values_json) as ProviderCapabilities['toolChoiceValues'];
      } catch {
        // keep static defaults
      }
    }
    return {
      nativeTools: row.supports_function_calling === null ? base.nativeTools : row.supports_function_calling === 1,
      toolChoiceValues,
      contextWindow: row.context_window ?? base.contextWindow,
      retainReasoningContent: row.retain_reasoning_content === 1,
      requireToolStreamFlag: row.require_tool_stream_flag === 1,
      explicitParallelToolCalls: row.explicit_parallel_tool_calls === 1,
      // 静态 provider 属性（NVIDIA 拒绝 system 角色），不随探测变化，始终回落 base。
      supportsSystemRole: base.supportsSystemRole,
    };
  }

  /**
   * Probes (or reuses) the capability row for (provider, model).
   * Trigger points: model switch, or missing row — never every turn.
   *
   * `signal` 是 run 级取消信号：等待首事件期间用户中止 / 服务关闭时，探测请求
   * 必须随之中止，而不是继续白跑到上游超时再写回能力表（R5 实测 4,982 ms）。
   */
  async probe(
    provider: string,
    model: string,
    apiKey: string,
    baseUrl: string,
    signal?: AbortSignal,
  ): Promise<{
    supports: boolean;
    probed: boolean;
    status: 'supported' | 'unsupported' | 'failed' | 'cached' | 'cancelled';
    capabilities: ProviderCapabilities;
  }> {
    const cached = this.capabilities.get(provider, model);
    const staticCaps = capabilitiesFor(provider);
    if (cached && (cached.probe_status === 'supported' || cached.probe_status === 'unsupported')) {
      return { supports: cached.probe_status === 'supported', probed: false, status: 'cached', capabilities: staticCaps };
    }
    // 已取消：不发起探测，也不写能力表（取消不是能力结论）。
    if (signal?.aborted) {
      return { supports: staticCaps.nativeTools, probed: false, status: 'cancelled', capabilities: staticCaps };
    }
    const outcome: ProbeOutcome = await this.adapter.probeToolSupport(
      {
        baseUrl,
        apiKey,
        model,
        messages: [{ role: 'user', content: 'ping' }],
        temperature: 0,
        maxTokens: 16,
        stream: false,
      },
      signal,
    );
    // 探测被取消：同样不落库。把 abort 缓存成 failed/supported 都会污染后续决策。
    if (outcome.status === 'cancelled') {
      return { supports: staticCaps.nativeTools, probed: false, status: 'cancelled', capabilities: staticCaps };
    }
    // A31-A-1：用合并后的能力值回写，而非纯静态值——避免探测覆盖缓存行已有的
    // contextWindow/toolChoiceValues（resolveCapabilities 明确让探测行胜出，这里不能反向写回静态值）。
    const caps = this.resolveCapabilities(provider, model);
    if (outcome.status === 'supported') {
      this.capabilities.upsert({
        provider,
        model,
        supportsFunctionCalling: true,
        probeStatus: 'supported',
        contextWindow: caps.contextWindow,
        toolChoiceValues: caps.toolChoiceValues,
        retainReasoningContent: caps.retainReasoningContent,
        requireToolStreamFlag: caps.requireToolStreamFlag,
        explicitParallelToolCalls: caps.explicitParallelToolCalls,
        notes: `探测通过：${outcome.evidence}`,
      });
      return { supports: true, probed: true, status: 'supported', capabilities: caps };
    }
    if (outcome.status === 'unsupported') {
      this.capabilities.upsert({
        provider,
        model,
        supportsFunctionCalling: false,
        probeStatus: 'unsupported',
        contextWindow: caps.contextWindow,
        toolChoiceValues: caps.toolChoiceValues,
        retainReasoningContent: caps.retainReasoningContent,
        requireToolStreamFlag: caps.requireToolStreamFlag,
        explicitParallelToolCalls: caps.explicitParallelToolCalls,
        notes: outcome.evidence === 'tools_param_rejected' ? 'provider 拒绝 tools 参数' : '模型返回纯文本',
      });
      return { supports: false, probed: true, status: 'unsupported', capabilities: caps };
    }
    // failed: cache as failed (not unsupported), keep static defaults for the decision.
    this.capabilities.upsert({
      provider,
      model,
      supportsFunctionCalling: null,
      probeStatus: 'failed',
      contextWindow: caps.contextWindow,
      toolChoiceValues: caps.toolChoiceValues,
      notes: `探测失败：${outcome.detail}`,
    });
    return { supports: caps.nativeTools, probed: true, status: 'failed', capabilities: caps };
  }

  /** Chooses the channel for a request; auto follows the probe result. */
  async decide(
    mode: ChannelMode,
    provider: string,
    model: string,
    apiKey: string,
    baseUrl: string,
    signal?: AbortSignal,
  ): Promise<ChannelDecision> {
    const capabilities = this.resolveCapabilities(provider, model);
    if (mode === 'native') {
      return { channel: 'native', degraded: false, degradedReason: null, capabilities };
    }
    if (mode === 'react') {
      return { channel: 'react', degraded: false, degradedReason: null, capabilities };
    }
    const probe = await this.probe(provider, model, apiKey, baseUrl, signal);
    // 取消不是“探测未通过”：别把取消写进 degradedReason，run 会立刻终止。
    if (probe.status === 'cancelled') {
      // Use probe capabilities if available, otherwise fall back to static capabilities
      const probeCapabilities = probe.capabilities ?? capabilities;
      return { channel: probeCapabilities.nativeTools ? 'native' : 'react', degraded: false, degradedReason: null, capabilities: probeCapabilities };
    }
    if (probe.supports) {
      return { channel: 'native', degraded: false, degradedReason: null, capabilities };
    }
    return {
      channel: 'react',
      degraded: true,
      degradedReason:
        probe.status === 'unsupported'
          ? '该模型不支持原生 function calling，已切换提示词解析模式'
          : '能力探测未通过，暂时使用提示词解析模式',
      capabilities,
    };
  }

  /**
   * Runtime degradation: a native turn that fails because the provider rejects
   * the tools parameter (400/422 naming tools/function) flips to ReAct.
   */
  /**
   * A31-A-3：只识别「提供商/模型不支持 function calling 这一能力」的信号。
   * 工具调用内部的运行时错误（invalid tool_use_id / function arguments / timeout / 配置错误）
   * 不是通道能力问题，误判会导致 native 被错误降级到 react。
   * 模式收紧为：明确的能力否定措辞，或 tools 参数本身被拒绝。
   */
  static shouldDegrade(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    const toolRelatedPatterns = [
      /function calling (?:is )?not (?:supported|enabled|available)/i,
      /does not support function calling/i,
      /function calling (?:is )?(?:disabled|unsupported)/i,
      /\btools? parameter\b.*(?:invalid|rejected|unsupported|not (?:allowed|supported|recognized))/i,
      /\b(?:rejected|unrecognized|unknown)\b.*\btools? parameter\b/i,
      /\btools?\b.*(?:not supported|not allowed|unsupported|not recognized)/i,
      /\b(?:unrecognized|unknown)\b.*\btools?\b/i, // 422 unrecognized argument: tools
      // tool_calls/function_calls 结构本身被拒/无效（协议层），但排除 tool_use_id（结果层错误）
      /\btool_calls?\b.*(?:not supported|not allowed|unsupported|invalid|rejected)/i,
      /\bfunction_calls?\b.*(?:not supported|not allowed|unsupported|invalid|rejected)/i,
    ];
    return toolRelatedPatterns.some((pattern) => pattern.test(message));
  }
}
