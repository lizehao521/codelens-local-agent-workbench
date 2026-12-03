/**
 * SseWriter — typed event → frame bridge for the agent loop. Thin over utils/sse.ts;
 * exists so services never touch Express Response directly (dependency rule).
 */

import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { setSSEHeaders, startSSEHeartbeat, endSSE } from '../../utils/sse.js';
import type { AgentEvent, AgentEventMap, AgentEventName, AgentRunStage } from '../../types/agent-events.js';

export interface SseWriterOptions {
  /** 单连接待发送字节上限；超过即中止（默认 8 MiB，足够容纳正常大 delta）。 */
  maxPendingBytes?: number;
  /** 超限回调：用于 abort 本次 run，停止继续读取上游。 */
  onOverflow?: (pendingBytes: number) => void;
}

const DEFAULT_MAX_PENDING_BYTES = 8 * 1024 * 1024;

export class SseWriter {
  private readonly stopHeartbeat: () => void;
  private closed = false;
  /** R3：run 级阶段计时。writer 与单次请求一一对应，天然是 run 的作用域。 */
  private stageRunId = '';
  private stageStartedAt = 0;
  private readonly emittedStages = new Set<AgentRunStage>();
  /** D32：自上次 drain 以来未冲刷的字节数（res.write 返回 false 时累加）。 */
  private pendingBytes = 0;
  private overflowed = false;
  private readonly onDrain = (): void => {
    this.pendingBytes = 0;
  };

  constructor(
    private readonly res: Response,
    private readonly options: SseWriterOptions = {},
  ) {
    setSSEHeaders(res);
    this.stopHeartbeat = startSSEHeartbeat(res);
    res.on?.('drain', this.onDrain);
  }

  /** 请求被接受时调用一次（在访问上游之前），返回本次 run 的标识。 */
  beginRunStage(runId: string = randomUUID()): string {
    if (this.stageStartedAt === 0) {
      this.stageRunId = runId;
      this.stageStartedAt = Date.now();
    }
    return this.stageRunId;
  }

  /** 当前 run 标识（未开始时为空串）。 */
  get runId(): string {
    return this.stageRunId;
  }

  /**
   * 发一个阶段事件。同一阶段只发一次——connecting 由 controller 与 loop 双保险时不会重复，
   * 多轮迭代中的 reasoning / content 也不会把流刷成噪声。
   */
  emitStage(stage: AgentRunStage, detail: string | null = null): void {
    if (this.closed || this.res.writableEnded || this.res.destroyed) return;
    if (this.stageStartedAt === 0) this.beginRunStage();
    if (this.emittedStages.has(stage)) return;
    this.emittedStages.add(stage);
    const now = Date.now();
    this.emit('stage', {
      runId: this.stageRunId,
      stage,
      at: now,
      elapsedMs: now - this.stageStartedAt,
      detail,
    });
  }

  emit<K extends AgentEventName>(event: K, payload: AgentEventMap[K]): void {
    if (this.closed || this.res.writableEnded || this.res.destroyed) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    const flushed = this.res.write(frame);
    if (flushed) {
      this.pendingBytes = 0;
      return;
    }
    // 慢读客户端：内核缓冲已满。累计未冲刷字节，超过上限就中止，避免内存放大。
    this.pendingBytes += Buffer.byteLength(frame, 'utf8');
    const limit = this.options.maxPendingBytes ?? DEFAULT_MAX_PENDING_BYTES;
    if (this.pendingBytes > limit && !this.overflowed) {
      this.overflowed = true;
      this.options.onOverflow?.(this.pendingBytes);
      // 尽量给客户端一个明确终止原因，然后收尾（不再继续堆积）。
      try {
        this.res.write(
          `event: error\ndata: ${JSON.stringify({
            code: 'SSE_BACKPRESSURE',
            message: `客户端读取过慢：待发送数据超过 ${limit} 字节，已中止本次任务`,
            retryable: false,
          })}\n\n`,
        );
      } catch {
        /* 连接可能已坏，忽略 */
      }
      this.close();
    }
  }

  emitEvent(agentEvent: AgentEvent): void {
    this.emit(agentEvent.type, agentEvent.payload as never);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopHeartbeat();
    this.res.off?.('drain', this.onDrain);
    endSSE(this.res);
  }

  get isClosed(): boolean {
    return this.closed;
  }
}
