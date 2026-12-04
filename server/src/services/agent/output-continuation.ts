/**
 * A-16 输出续写装配：把被 length 截断的正文落盘为「续写锚点」，供下一轮接着写。
 *
 * 为什么单独成模块：
 *   - 决策（是否重试）留在 agent-loop，落盘 + 诊断文案放这里，避免循环依赖；
 *   - 纯函数签名 => 可直接写真，不必起整台 Agent 服务。
 *
 * 关键语义：被截断的半截正文必须落库（role=assistant, finish_reason=length），
 * 再补一条 user 续写指令；下一轮 buildView 从 session 历史读到它们，模型才知道
 * 「接着已写正文写、不要从头」——否则重跑只是从头重写，等于白烧一次 reasoning。
 */
import type { TurnIR } from './turn-ir.js';

export interface ContinuationMessageSink {
  insert(input: {
    sessionId: string;
    role: 'assistant' | 'user';
    content: string;
    segmentsJson?: string | null;
    reasoningContent?: string | null;
    finishReason?: string | null;
    usageJson?: string | null;
    tokens?: number;
  }): unknown;
}

export interface ContinuationStageSink {
  emitStage(stage: string, detail: string): void;
}

/**
 * A-17：reasoning-only 截断——预算全烧在思维链、正文一字未出。
 * 这类不能走「续写锚点」路径（没有半截正文可续，落空锚点只会让下一轮从头重烧），
 * 必须由 agent-loop 走「纯放大预算重跑」的独立分支。
 */
export function isReasoningOnlyTruncation(turn: TurnIR): boolean {
  return turn.finishReason === 'length' && turn.text.trim() === '' && turn.reasoning.trim() !== '';
}

/** 是否因 length 截断且无工具调用而需要「放大预算 + 续写」。 */
export function shouldRetryTruncated(turn: TurnIR, retryCount: number, maxRetries: number): boolean {
  if (turn.finishReason !== 'length') return false;
  if (turn.toolCalls.length > 0) return false;
  // A-17：空正文（reasoning 烧光）不落续写锚点，交给独立分支处理。
  if (isReasoningOnlyTruncation(turn)) return false;
  return retryCount < maxRetries;
}

/** 续写指令：明确告诉模型接着已落盘正文写，不要从头。 */
export const CONTINUATION_PROMPT =
  '[续写指令] 上一轮正文因 max_tokens 上限被截断，已写部分已落盘为上下文。请接着已落盘正文继续写，不要从头重复。';

/** 落盘截断正文 + 续写指令，并发诊断阶段。返回落盘消息数（恒为 2）。 */
export function persistContinuation(p: {
  messages: ContinuationMessageSink;
  sse: ContinuationStageSink;
  sessionId: string;
  turn: TurnIR;
  next: number;
  retryCount: number;
  maxRetries: number;
  estimateTokens: (text: string, reasoning: string) => number;
}): number {
  const { messages, sse, sessionId, turn, next, retryCount, maxRetries, estimateTokens } = p;
  messages.insert({
    sessionId,
    role: 'assistant',
    content: turn.text,
    segmentsJson: JSON.stringify([{ type: 'text', text: turn.text }]),
    reasoningContent: turn.reasoning || null,
    finishReason: 'length',
    usageJson: JSON.stringify(turn.usage),
    tokens: estimateTokens(turn.text, turn.reasoning),
  });
  messages.insert({ sessionId, role: 'user', content: CONTINUATION_PROMPT });
  sse.emitStage(
    'budget_adapted',
    `输出被推理耗尽（finish_reason=length）：已落盘 ${turn.text.length} 字截断正文，` +
      `预算放大到 ${next}，下一轮接着已落盘正文续写、不要从头（第 ${retryCount}/${maxRetries} 次）`,
  );
  return 2;
}
