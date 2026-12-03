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
      // A-52/A-53（双开复核 A/B 一致指出）：以 resolveCapabilities 为唯一合并口径，
      // 让探测行的 context_window/tool_choice_values/retain_* 等字段全部生效；
      // supports 布尔也由它折算，避免 cached 路径与主路径出现两份能力快照。
      const caps = this.resolveCapabilities(provider, model);
      return { supports: caps.nativeTools, probed: false, status: 'cached', capabilities: caps };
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
      // A-52：probe 结论必须覆盖静态默认值，否则探测通过后同一 run 仍不发 tools。
      return { supports: true, probed: true, status: 'supported', capabilities: { ...caps, nativeTools: true } };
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
      return { supports: false, probed: true, status: 'unsupported', capabilities: { ...caps, nativeTools: false } };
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
      // A-52：显式 native 是用户对该模型的能力声明，不能被「未探测时的静态保守默认
      // nativeTools=false」反向否决——否则通道标 native、请求却一个 tools 都不带，
      // 模型只能空口说"让我读文件"。上游真拒绝 tools 时由 shouldDegrade 降级 react。
      // A-53：若能力表已明确判过 unsupported，仍尊重显式意图，但补可观测告警。
      const knownUnsupported = this.capabilities.get(provider, model)?.probe_status === 'unsupported';
      return {
        channel: 'native',
        degraded: false,
        degradedReason: knownUnsupported
          ? '显式指定 native，但该模型曾被探测判定不支持 tools；仍按 native 发送，上游拒绝时自动降级'
          : null,
        capabilities: { ...capabilities, nativeTools: true },
      };
    }
    if (mode === 'react') {
      return { channel: 'react', degraded: false, degradedReason: null, capabilities };
    }
    const probe = await this.probe(provider, model, apiKey, baseUrl, signal);
    // 取消不是“探测未通过”：别把取消写进 degradedReason，run 会立刻终止。
    if (probe.status === 'cancelled') {
      // probe() 所有返回路径都带 capabilities（类型非可选），无需 ?? 兜底。
      return { channel: probe.capabilities.nativeTools ? 'native' : 'react', degraded: false, degradedReason: null, capabilities: probe.capabilities };
    }
    if (probe.supports) {
      // A-52：用 probe 刷新后的能力，而不是 decide 开头那份探测前快照。
      return { channel: 'native', degraded: false, degradedReason: null, capabilities: probe.capabilities };
    }
    return {
      channel: 'react',
      degraded: true,
      degradedReason:
        probe.status === 'unsupported'
          ? '该模型不支持原生 function calling，已切换提示词解析模式'
          : '能力探测未通过，暂时使用提示词解析模式',
      // A-53：与 supports / cancelled 分支对齐，返回探测后的能力（unsupported 已在
      // probe() 内落成 nativeTools=false），不能让「react 通道 + nativeTools=true」并存。
      capabilities: probe.capabilities,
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
      // A-53（双开复核）：参数名在前、否定词在后的常见 400/422 措辞，
      // 如 "tools is not a valid parameter" / "tools: unexpected field"。
      // 只认参数名 `tools`（复数）：单数 tool/tool_use_id/tool result 属于结果层，必须排除。
      /\btools\b[^.]{0,40}\b(?:not (?:a )?valid|invalid|unsupported|unknown|unexpected|not allowed)\b/i,
      /\b(?:invalid|unsupported|unexpected)\b[^.]{0,30}\btools\b/i,
      // A-53（双开复核第二轮）：否定词在前的措辞，如 "does not support tool calling"；
      // 以及 tool_choice 参数被拒。单数 tool 只允许紧跟 calling/use 等能力语境，
      // 且 \b 边界天然排除 tool_use_id（结果层）。
      /\bdoes not support\b[^.]{0,30}\btool(?:s|_choice)?\b/i,
      /\btool_choice\b[^.]{0,40}\b(?:not supported|not allowed|unsupported|invalid|unrecognized)\b/i,
      // tool_calls/function_calls 结构本身被拒/无效（协议层），但排除 tool_use_id（结果层错误）
      /\btool_calls?\b.*(?:not supported|not allowed|unsupported|invalid|rejected)/i,
      /\bfunction_calls?\b.*(?:not supported|not allowed|unsupported|invalid|rejected)/i,
      // R9：错误体截断窗外的工具参数拒绝由 adapter 在全量体上识别后打标，
      // 这里认标记即可，不依赖截断窗口里的原文措辞。
      /\[tool-parameter-rejected\]/,
    ];
    return toolRelatedPatterns.some((pattern) => pattern.test(message));
  }
}
