/**
 * 判据 · A-16 推理型模型输出截断续写（Judge / 尺子侧）
 *
 * ── 缺口现场（2026-11-29，长任务书派单）──────────────────────────────
 * 任务书 4.8KB → prompt 21004 tokens → reasoning 把 8192 completion 全烧光 →
 * 正文只写出 1 条就被 finish_reason=length 砍断，等于白跑。
 * 系统在 agent-loop.service.ts:1130 有一段自动提预算重试，但三重失灵：
 *   1. agent.schema.ts:37 maxTokens.max(8192)  —— 容器被焊死，调用方想传更大值也被拒；
 *   2. output-budget.ts CAP=4096                —— 重试把 8192 降到 4096，适得其反；
 *   3. 触发条件 text.trim()==='' && !budgetAdapted —— 「写了半截被截断」正文非空，不触发，
 *                                                  且只允许一次。
 *
 * ── 判据钉什么 ──────────────────────────────────────────────────────
 * 三处改造必须作为一个整体成立，缺一处都不算修好：
 *   A. schema 放宽 maxTokens 上限，使「调容器」这条路真正可用（默认仍 2048，不动默认行为）；
 *   B. output-budget 的 CAP 抬到 ≥ 调用方原值，翻倍后不降预算；
 *   C. agent-loop 用「按次计数 + 正文非空也算截断 + 续写模式」替代布尔单次+空正文门控。
 * 每条都是可证伪断言：改漏一处，对应 it 必红。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { persistContinuation, shouldRetryTruncated, CONTINUATION_PROMPT } from '../src/services/agent/output-continuation.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const readSrc = (rel: string): string => readFileSync(path.join(serverRoot, rel), 'utf8');

// 纯函数来源：从 src 动态载入（红基线阶段这些模块/字段不存在 → 断言失败即红）
async function loadBudget(): Promise<Record<string, unknown>> {
  return (await import('../src/services/agent/output-budget.js')) as unknown as Record<string, unknown>;
}

describe('A · maxTokens 容器上限放开（不动默认行为）', () => {
  it('schema 接受 32768 —— 现在 max(8192) 会拒', async () => {
    const { AgentRequestSchema } = await import('../src/validators/agent.schema.js');
    const parsed = AgentRequestSchema.safeParse({
      provider: 'nvidia',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
      message: 'probe',
      maxTokens: 32768,
    });
    expect(parsed.success, JSON.stringify(parsed.error?.issues ?? [])).toBe(true);
  });

  it('schema 仍接受 65536（推理型模型 reasoning 可能吃满 32k）', async () => {
    const { AgentRequestSchema } = await import('../src/validators/agent.schema.js');
    const parsed = AgentRequestSchema.safeParse({
      provider: 'nvidia', model: 'm', message: 'probe', maxTokens: 65536,
    });
    expect(parsed.success).toBe(true);
  });

  it('默认值仍是 2048 —— 放开上限不等于改默认行为', async () => {
    const { AgentRequestSchema } = await import('../src/validators/agent.schema.js');
    const parsed = AgentRequestSchema.parse({ provider: 'nvidia', model: 'm', message: 'probe' });
    expect(parsed.maxTokens).toBe(2048);
  });
});

describe('B0 · 续写模块写真（真落盘，非假文案）', () => {
  const mkTurn = (o: Partial<{ finishReason: string; toolCalls: unknown[]; text: string }> = {}) => ({
    text: o.text ?? '第一 finding 写了半句',
    reasoning: '思考',
    usage: { promptTokens: 10, completionTokens: 8192 },
    toolCalls: (o.toolCalls ?? []) as never[],
    finishReason: (o.finishReason ?? 'length') as 'length',
    warnings: [],
  }) as never;

  it('length + 无工具 + 未超次 => 续写；正文非空也算', () => {
    expect(shouldRetryTruncated(mkTurn(), 0, 3)).toBe(true);
    expect(shouldRetryTruncated(mkTurn({ text: '半截正文' }), 0, 3)).toBe(true);
  });

  it('超次 / stop / 有工具调用 => 不续写', () => {
    expect(shouldRetryTruncated(mkTurn(), 3, 3)).toBe(false);
    expect(shouldRetryTruncated(mkTurn({ finishReason: 'stop' }), 0, 3)).toBe(false);
    expect(shouldRetryTruncated(mkTurn({ toolCalls: [{ id: 'x' }] }), 0, 3)).toBe(false);
  });

  it('多级放大链路 8192→16384→32768→65536，不降档', async () => {
    const m = await loadBudget();
    const fn = m.adaptOutputBudget as (n: number) => number;
    const seq: number[] = [];
    let n = 8192;
    for (let i = 0; i < (m.OUTPUT_BUDGET_MAX_RETRIES as number); i++) { n = fn(n); seq.push(n); }
    expect(seq).toEqual([16384, 32768, 65536]);
  });

  it('persistContinuation 真落盘 2 条：assistant(length 正文) + user(续写指令)', () => {
    const rows: Record<string, unknown>[] = [];
    const stages: Array<[string, string]> = [];
    const n = persistContinuation({
      messages: { insert: (i) => { rows.push(i as Record<string, unknown>); return {} as never; } },
      sse: { emitStage: (s, d) => stages.push([s, d]) },
      sessionId: 's1',
      turn: mkTurn({ text: '已写半句正文' }),
      next: 16384, retryCount: 1, maxRetries: 3,
      estimateTokens: (t) => t.length,
    });
    expect(n).toBe(2);
    expect(rows[0]).toMatchObject({ role: 'assistant', content: '已写半句正文', finishReason: 'length', sessionId: 's1' });
    expect(rows[1]).toMatchObject({ role: 'user', content: CONTINUATION_PROMPT });
    expect(CONTINUATION_PROMPT).toMatch(/接着已落盘正文继续写|不要从头/);
    expect(stages[0]?.[0]).toBe('budget_adapted');
    expect(stages[0]?.[1]).toMatch(/续写|不要从头/);
  });
});

describe('B · 预算自适应不降预算、可多次', () => {
  it('CAP ≥ 65536 —— 原 4096 会把 8192 降档', async () => {
    const m = await loadBudget();
    expect(m.OUTPUT_BUDGET_CAP).toBeGreaterThanOrEqual(65536);
  });

  it('adaptOutputBudget(8192) 翻倍到 16384，不再降回 4096', async () => {
    const m = await loadBudget();
    const fn = m.adaptOutputBudget as (n: number) => number;
    expect(fn(8192)).toBe(16384);
  });

  it('adaptOutputBudget 受 CAP 封顶，不无限放大', async () => {
    const m = await loadBudget();
    const fn = m.adaptOutputBudget as (n: number) => number;
    const cap = m.OUTPUT_BUDGET_CAP as number;
    expect(fn(cap * 2)).toBe(cap);
  });

  it('非法输入回落到 MIN', async () => {
    const m = await loadBudget();
    const fn = m.adaptOutputBudget as (n: number) => number;
    expect(fn(Number.NaN)).toBe(m.OUTPUT_BUDGET_MIN);
    expect(fn(0)).toBe(m.OUTPUT_BUDGET_MIN);
  });

  it('MAX_RETRIES ≥ 2 —— 允许「8192→16384→32768」多级放大', async () => {
    const m = await loadBudget();
    expect(m.OUTPUT_BUDGET_MAX_RETRIES as number).toBeGreaterThanOrEqual(2);
  });
});

describe('C · 触发条件放宽：正文非空也算截断、按次计数、续写模式', () => {
  const loopSrc = (): string => readSrc('src/services/agent/agent-loop.service.ts');

  it('不再用 text.trim()==="" 把半截正文排除在截断之外', () => {
    const src = loopSrc();
    expect(src).not.toMatch(/turn\.text\.trim\(\)\s*===\s*''\s*&&\s*turn\.finishReason/);
  });

  it('布尔单次 budgetAdapted 升级为按次计数 budgetAdaptCount', () => {
    const src = loopSrc();
    expect(src).toMatch(/let\s+budgetAdaptCount\s*=\s*0/);
    expect(src).not.toMatch(/let\s+budgetAdapted\s*=\s*false/);
    expect(src).toMatch(/budgetAdaptCount\s*\+=\s*1/);
  });

  it('截断时要求模型「接着已落盘正文续写」而非从头重写', () => {
    const src = loopSrc();
    // 续写提示必须出现在 retry 场景的诊断文案里，且明确「不要从头」
    expect(src).toMatch(/续写|接着.{0,8}(写|输出)/);
    expect(src).toMatch(/不要从头|无需从头|避免从头|接着已/);
  });

  it('次数用尽后有明确降级诊断，不静默把半截正文当完整答案', () => {
    const src = loopSrc();
    expect(src).toMatch(/MAX_RETRIES|budgetAdaptCount\s*>=\s*\w+|次数.{0,6}(用尽|上限)/);
  });
});
