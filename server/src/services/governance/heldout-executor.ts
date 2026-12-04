/**
 * P2-1：按策略版本钉住执行的探针执行器（解除 P1-6 边界）。
 *
 * 语义：run(task, policyVersion) 用 **该版本的 π 快照** 构造 system prompt，
 * 经 chat 端口跑一轮探针，产出 ProbeExecution（工具成功率/收敛/语义完成度）。
 * 不经过 agent 主循环——探针**绝不**触发 judge→π′（不污染策略），这是与
 * 真实 run 的关键差异，也是把它独立成执行器的原因。
 */
import { buildSystemPrompt } from '../agent/system-prompt.js';
import type { Policy } from '../../repositories/policy.repository.js';
import { ruleSemanticAssessor } from '../judge/semantic.js';
import {
  HeldoutRepository, HeldoutService,
  type HeldoutDb, type ProbeExecution, type ProbeExecutor, type ProbeTask,
} from './heldout-service.js';
import { DEFAULT_PROBE_TASKS, selectProbeTasks } from './heldout-probe-tasks.js';

export interface ProbeChatResult {
  content?: string;
  toolCalls?: unknown[];
  usage?: { promptTokens?: number; completionTokens?: number };
}

export interface PinnedProbeDeps {
  getVersion(version: number): Policy | undefined;
  chat(input: { system: string; message: string; maxTokens: number }): Promise<ProbeChatResult>;
  /** L2 语义完成度（0..1）；返回 null = 评估器不可用（走 U4）。 */
  assess?(goal: string, finalAnswer: string): number | null;
}

function defaultAssess(goal: string, finalAnswer: string): number | null {
  try {
    const v = ruleSemanticAssessor.assess({
      goal,
      finalAnswer,
      assistantTurns: 1,
      toolSummary: { total: 0, success: 0, failed: 0 },
      finishReason: 'stop',
      charCount: { goal: goal.length, finalAnswer: finalAnswer.length },
      goalTruncated: false,
      answerTruncated: false,
      truncated: false,
    });
    return typeof v.score === 'number' && Number.isFinite(v.score) ? v.score : null;
  } catch {
    return null;
  }
}

export function createPinnedProbeExecutor(deps: PinnedProbeDeps): ProbeExecutor {
  return {
    async run(task: ProbeTask, policyVersion: number): Promise<ProbeExecution> {
      const snapshot = deps.getVersion(policyVersion);
      if (!snapshot) throw new Error(`POLICY_VERSION_NOT_FOUND:${policyVersion}`);
      // buildSystemPrompt 的 taskKind 是 analyze/explain/... 枚举；探针 taskKind 只作提示，
      // 无法映射时用自由对话基座（不引入第二种枚举）。
      const kind = (task.taskKind === 'analyze' ? 'analyze' : undefined) as never;
      const system = buildSystemPrompt(kind, snapshot);
      const result = await deps.chat({ system, message: task.message, maxTokens: task.maxTokens });
      // 归一化：ok 未给时按 arguments 可解析 JSON 判定（探针不执行工具，参数合法性是可测代理）
      const tools = ((result.toolCalls ?? []) as Array<{ name?: string; arguments?: string; ok?: boolean }>).map((t) => {
        if (typeof t.ok === 'boolean') return { name: t.name ?? 'unknown', ok: t.ok };
        // F-6 收紧：参数必须是**非 null 的对象**才算 ok（'null'/'123'/'"str"' 均不合法）
        let ok = false;
        try {
          const parsed: unknown = JSON.parse(t.arguments ?? '{}');
          ok = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
        } catch { ok = false; }
        return { name: t.name ?? 'unknown', ok };
      });
      const content = result.content ?? '';
      const ok = tools.filter((t) => t.ok).length;
      const assess = deps.assess ?? defaultAssess;
      return {
        taskId: task.id,
        toolSuccessRate: tools.length === 0 ? 1 : ok / tools.length,
        terminal: content.trim().length > 0,
        semanticScore: assess(task.message, content),
        // F-5a：usage 缺失按 maxTokens 上界估算（预算闸不得因缺 usage 永不触发）
        tokensUsed: (result.usage?.promptTokens ?? 0) + (result.usage?.completionTokens ?? 0) || task.maxTokens,
        maxTokens: task.maxTokens,
      };
    },
  };
}

/**
 * P2-5 组合根装配：影子评估服务 +（可选）真实上游探针口。
 * 未配 HELDOUT_PROBE_API_KEY 时用「显式抛错」执行器——评估落 U1 undecidable（fail-open），
 * 绝不产假数据；配上后探针经 adapter.chat 跑真实上游（成本闸：maxTokens=探针预算）。
 */
export function createHeldoutShadow(
  db: HeldoutDb,
  policy: { getVersion(version: number): Policy | undefined },
  adapter: {
    chat(params: {
      baseUrl: string; apiKey: string; model: string;
      messages: Array<{ role: string; content: string }>;
      temperature: number; maxTokens: number; stream: boolean;
    }): Promise<{
      content?: string;
      toolCalls?: unknown[];
      usage?: { promptTokens?: number; completionTokens?: number };
    }>;
  },
  env?: { baseUrl?: string; model?: string; apiKey?: string; extraProbes?: ProbeTask[] },
): HeldoutService | undefined {
  if (process.env.HELDOUT_SHADOW !== '1') return undefined;
  const apiKey = env?.apiKey ?? process.env.HELDOUT_PROBE_API_KEY ?? '';
  const executor: ProbeExecutor = apiKey
    ? createPinnedProbeExecutor({
        getVersion: (v) => policy.getVersion(v),
        chat: ({ system, message, maxTokens }) => adapter.chat({
          baseUrl: env?.baseUrl ?? process.env.HELDOUT_PROBE_BASE_URL ?? 'https://integrate.api.nvidia.com',
          apiKey,
          model: env?.model ?? process.env.HELDOUT_PROBE_MODEL ?? 'thinkingmachines/inkling-2-small',
          messages: [{ role: 'system', content: system }, { role: 'user', content: message }],
          temperature: 0,
          maxTokens,
          stream: false,
        }),
      })
    : { run: async () => { throw new Error('P2: HELDOUT_PROBE_API_KEY 未配置'); } };
  return new HeldoutService({
    repo: new HeldoutRepository(db),
    // G3：核心 3 个固定 + 轮换 n 个（语料来自 env.extraProbes；无语料=纯核心集）
    tasks: (seed: number) => [
      ...DEFAULT_PROBE_TASKS,
      ...selectProbeTasks(env?.extraProbes ?? [], seed, 2),
    ],
    executor,
  });
}
