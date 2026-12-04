/**
 * Tool-calling capability probe (AC-01 / D1).
 *
 * 独立成模块的原因：adapter 已顶到行数棘轮上限，而探测语义（尤其推理型模型）
 * 又必须完整可测。这里只做判定，网络与请求体组装由 adapter 注入。
 *
 * 判定口径：
 *  - 返回 tool_calls                     → supported
 *  - provider 明确拒绝 tools 参数         → unsupported/tools_param_rejected
 *  - 纯文本正常结束（没有推理）           → unsupported/text_response
 *  - 只有推理 / 被 length 截断            → 先用更大预算重试；仍无结论 → failed（不落 unsupported）
 *  - 网络/鉴权失败                        → failed
 *
 * 关键：`unsupported` 会被 channel-router 缓存，等于永久把模型钉死在 ReAct 上；
 * 所以「没测出来」只能报 failed，不能报 unsupported。
 */

import type { ChatParams, ProbeOutcome } from './openai-compatible.adapter.js';
import type { ProviderToolSpec } from '../types/index.js';

const PROBE_MAX_TOKENS = 256;
const PROBE_RETRY_MAX_TOKENS = 2048;

const PROBE_TOOL: ProviderToolSpec = {
  type: 'function',
  function: {
    name: '__probe__',
    description: 'Connectivity probe',
    parameters: {
      type: 'object',
      properties: { ping: { type: 'string' } },
      required: ['ping'],
    },
  },
};

export interface ProbeTransport {
  post(params: ChatParams, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response>;
  buildBody(
    params: ChatParams,
    tool: ProviderToolSpec,
    maxTokens: number,
    toolChoice: 'required' | 'auto',
  ): Record<string, unknown>;
  /** 脱敏（错误报文里可能回显上游 key）。 */
  redact(message: string): string;
}

interface ProbeChoice {
  hasToolCalls: boolean;
  hasContent: boolean;
  hasReasoning: boolean;
  finishReason: unknown;
}

/** 只有推理 / 被截断 ⇒ 探测尚无结论；纯文本 ⇒ 模型确实没调工具。 */
function inconclusive(choice: ProbeChoice): boolean {
  return (
    !choice.hasToolCalls &&
    !choice.hasContent &&
    (choice.hasReasoning || choice.finishReason === 'length')
  );
}

function transportFailure(response: Response): ProbeOutcome {
  const status = response.status;
  if (status === 401 || status === 403) return { status: 'failed', evidence: 'auth', detail: `HTTP ${status}` };
  return { status: 'failed', evidence: 'network', detail: `HTTP ${status}` };
}

export async function runToolSupportProbe(
  transport: ProbeTransport,
  params: ChatParams,
  signal?: AbortSignal,
): Promise<ProbeOutcome> {
  const sendProbe = (toolChoice: 'required' | 'auto', maxTokens = PROBE_MAX_TOKENS) =>
    transport.post(params, transport.buildBody(params, PROBE_TOOL, maxTokens, toolChoice), signal);

  const readChoice = async (response: Response): Promise<ProbeChoice | null> => {
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const choices = payload?.choices;
    if (!Array.isArray(choices) || choices.length === 0) return null;
    const choice = choices[0] as Record<string, unknown>;
    const message = choice?.message as Record<string, unknown> | undefined;
    return {
      hasToolCalls: Boolean(message && Array.isArray(message.tool_calls) && message.tool_calls.length > 0),
      hasContent: typeof message?.content === 'string' && message.content.trim().length > 0,
      hasReasoning:
        typeof message?.reasoning_content === 'string' && message.reasoning_content.trim().length > 0,
      finishReason: choice?.finish_reason,
    };
  };

  if (signal?.aborted) return { status: 'cancelled', evidence: 'aborted' };

  try {
    // 先用 `required`：`auto` 下模型「可以调但选择不调」会被误判成不支持。
    let usedToolChoice: 'required' | 'auto' = 'required';
    let response = await sendProbe(usedToolChoice);

    if (response.status === 400) {
      const bodyText = await response.text().catch(() => '');
      if (/tool_choice/i.test(bodyText)) {
        // 只拒绝 tool_choice 值的 provider → 回退 auto 再试一次。
        usedToolChoice = 'auto';
        response = await sendProbe(usedToolChoice);
      } else if (/tool|function/i.test(bodyText)) {
        return { status: 'unsupported', evidence: 'tools_param_rejected' };
      } else {
        return { status: 'failed', evidence: 'network', detail: 'HTTP 400' };
      }
    }

    if (!response.ok) return transportFailure(response);

    let choice = await readChoice(response);
    if (!choice) return { status: 'failed', evidence: 'network', detail: 'empty choices' };

    if (!choice.hasToolCalls && inconclusive(choice)) {
      // D1：推理型模型的思维链可能比 256 还长，或网关忽略 required 后只输出推理。
      // 给足预算再测一次，避免把「还没想完」当成「不支持 function calling」。
      response = await sendProbe(usedToolChoice, PROBE_RETRY_MAX_TOKENS);
      if (!response.ok) return transportFailure(response);
      choice = await readChoice(response);
      if (!choice) return { status: 'failed', evidence: 'network', detail: 'empty choices' };
    }

    if (choice.hasToolCalls) return { status: 'supported', evidence: 'tool_calls_returned' };
    if (inconclusive(choice)) {
      return {
        status: 'failed',
        evidence: 'probe_truncated',
        detail: 'probe returned reasoning without tool_calls after retry',
      };
    }
    return { status: 'unsupported', evidence: 'text_response' };
  } catch (err) {
    if (signal?.aborted) return { status: 'cancelled', evidence: 'aborted' };
    const message = err instanceof Error ? err.message : String(err);
    const authLike = /401|403|unauthor|api key|invalid/i.test(message);
    return {
      status: 'failed',
      evidence: authLike ? 'auth' : 'network',
      detail: transport.redact(message),
    };
  }
}
