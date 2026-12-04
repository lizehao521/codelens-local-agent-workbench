/**
 * Update service — the `Update` step of the reinforcement loop (强化内核宣言第1节):
 *   Improve(π) = π --Act--> τ --Judge--> r --Update--> π'
 * - turn judgment r into π' (append-only); never flatter the metric口径;
 * - every mutation rollable (no DELETE — rollback appends a revert version);
 * - getPolicy() lets the NEXT Act read π' (closes C2 open-loop).
 * Minimal closed loop, NOT full self-modifying RL; π surface = lessons + thresholds.
 */

import { rsiReleaseOn, rateThresholdDelta } from '../rsi/controlled-release.js';
import { reconcileCrossGenerationRollback as reconcileCrossGenerationRollbackImpl, policyContentEqual } from '../governance/crossgen-reconcile.js';
import type { Db } from '../../repositories/db.js';
import {
  PolicyRepository,
  type Policy,
  type PolicyVersionRow,
} from '../../repositories/policy.repository.js';
import { evictMarkedLessons, type LessonStatus } from './lesson-status.js';
import type { JudgeRepository } from '../../repositories/judge.repository.js';
import type { JudgeRunResult } from '../judge/types.js';
import {
  DEFAULT_INJECTION_BUDGET,
  injectionChars,
  lessonScore,
  selectInjections,
  type InjectionBudget,
  type LessonStat,
} from './lesson-budget.js';

export interface PolicyIncrement {
  /** 新增经验/提示（去重后追加）。 */
  addLessons?: string[];
  /** 移除已有经验（按精确文本匹配）。 */
  removeLessons?: string[];
  /** 覆盖/新增阈值。 */
  setThresholds?: Record<string, number>;
  /** 设置经验状态（合并进 lessonStatus；仅在有值时才写入字段，保持旧 JSON 形状不变）。 */
  setLessonStatus?: Record<string, LessonStatus>;
}

/** π 经验上限：超出时淘汰最无效的，避免无限增长污染上下文。 */
const MAX_LESSONS = 50;

/**
 * 本轮的注入视图：**存储侧不动**（policy 里仍是完整 lessons），只回答
 * 「这一轮实际要往 system prompt 里放哪几条」。
 *
 * 记账（recordInjections）与提示词（buildSystemPrompt）必须吃同一个数组，
 * 这就是把两件事收进同一个返回值的唯一理由。
 */
export interface InjectionView {
  /** 完整 π（lessons 未被裁剪）。消费者若要注入，须显式换成 lessons。 */
  policy: Policy;
  /** 已排序、已裁剪到预算内的经验。 */
  lessons: string[];
  /** 存在但本轮没注入的经验（按同一排序口径）。 */
  evicted: string[];
  /** lessons 的实际注入字符数（含序号前缀与换行，不含段落头）。 */
  chars: number;
  /** 读到的是哪一版 π（注入记账用它标注）。 */
  version: number;
}

/**
 * 判据 → 经验文案。每条判据对应一种真实失败模式，而不是一句万能套话。
 * 这是「r 必须来自 Judge」的落地：经验由判据决定，不由「看起来不错」决定。
 */
const CRITERION_LESSON: Record<string, string> = {
  'tool.success_rate':
    '此前任务中工具调用成功率偏低。执行前先核对参数、沙箱路径与权限边界，避免同一类失败重复发生。',
  'task.terminal':
    '此前任务出现过未收敛就结束的情况（迭代或预算耗尽、被中止）。应先确认关键信息再动手，尽早收敛到结果。',
  'loop.health':
    '此前任务触发过熔断，说明同一工具被反复重试。失败后应先换策略或换工具，不要重复同一调用。',
  'approval.friction':
    '此前任务的审批拒绝率偏高，说明操作意图与用户权限边界不符。先说明意图，或改用影响范围更小的参数。',
  'budget.efficiency':
    '此前任务 token 消耗接近或超过预算。应减少冗余读取与重复调用，一次取够所需信息。',
};

export class UpdateService {
  private readonly repo: PolicyRepository;

  /**
   * 延迟绑定的有效性来源（照抄 JudgeService.setThresholdsProvider 的模式）。
   * Update 需要读 Judge 的 `lessonEffectiveness`，而 Judge 需要读 π 的 thresholds，
   * 构造期互相注入会成环 —— 用 setter 在一处断开。
   */
  private effectivenessProvider?: () => LessonStat[] | null;

  /** 注入预算；默认 8 条 / 480 字符（见 lesson-budget.ts 的取值理由）。 */
  private injectionBudget: InjectionBudget = { ...DEFAULT_INJECTION_BUDGET };

  /**
   * @param judgeRepo 可选。提供时按「经验实际有效性」淘汰落后经验；
   *                  缺省时退化为按新旧淘汰（保持历史行为，向后兼容）。
   */
  constructor(
    db: Db,
    private readonly judgeRepo?: JudgeRepository,
  ) {
    this.repo = new PolicyRepository(db);
  }

  /**
   * 绑定「经验有效性」的来源（runtime 在构造完 JudgeService 后调用）。
   * 返回 null 表示「排序依据不可得」——getInjectableView 据此退化为全量注入。
   */
  setEffectivenessProvider(fn: () => LessonStat[] | null): void {
    this.effectivenessProvider = fn;
  }

  /** 设置注入预算。入参会被拷贝：外部随后改自己的对象不该动态改变已生效的预算。 */
  setInjectionBudget(budget: InjectionBudget): void {
    this.injectionBudget = { maxLessons: budget.maxLessons, maxChars: budget.maxChars };
  }

  /**
   * 注入预算机械守卫：不信任下游实现细节，只校验三条不变量，越界即按预算
   * 重新裁剪——保证 lessons ≤ maxLessons、chars ≤ maxChars、且 lessons+evicted
   * = 全量（不静默丢弃）。这是判据语义的最后一道闸。
   */
  private static enforceInjectionBudget(
    all: string[], sel: { lessons: string[]; evicted: string[] }, budget: InjectionBudget,
  ): { lessons: string[]; evicted: string[]; chars: number } {
    const maxL = UpdateService.normLimit(budget.maxLessons);
    const maxC = UpdateService.normLimit(budget.maxChars);
    let lessons = sel.lessons;
    if (maxL > 0 && lessons.length > maxL) lessons = lessons.slice(0, maxL);
    if (maxC > 0) {
      let chars = injectionChars(lessons);
      while (lessons.length > 1 && chars > maxC) { lessons = lessons.slice(0, -1); chars = injectionChars(lessons); }
    }
    const selSet = new Set(lessons);
    const ev = new Set<string>();
    for (const l of sel.evicted) ev.add(l);
    for (const l of sel.lessons) if (!selSet.has(l)) ev.add(l);
    for (const l of all) if (!selSet.has(l)) ev.add(l);
    const evicted = [...ev];
    // 机械自检：判据语义的最后一道闸。任何一条被打破都说明排序/守卫逻辑有缺陷，
    // 直接抛错而不是让超限视图（或静默丢弃）流到下游。
    if (maxL > 0 && lessons.length > maxL) {
      throw new Error(
        `injection budget violated: lessons=${lessons.length} > maxLessons=${maxL}`,
      );
    }
    if (maxC > 0 && injectionChars(lessons) > maxC && lessons.length > 0) {
      throw new Error(
        `injection budget violated: chars=${injectionChars(lessons)} > maxChars=${maxC}`,
      );
    }
    if (lessons.length + evicted.length !== all.length) {
      throw new Error(
        `injection budget violated: lessons(${lessons.length})+evicted(${evicted.length}) != total(${all.length})`,
      );
    }
    return { lessons, evicted, chars: injectionChars(lessons) };
  }

  private static normLimit(v: number | undefined): number {
    if (v === undefined || !Number.isFinite(v)) return 0;
    return v > 0 ? Math.floor(v) : 0;
  }

  /**
   * 单一求值点：本轮该注入什么。裁剪只发生在注入视图，getPolicy 永远返回
   * 完整 lessons（不写回 policy）。无 effectivenessProvider 时退化为全量注入
   * —— 截断需要排序依据，无依据时取前 N 条等于按追加顺序偏袒老经验。
   */
  getInjectableView(): InjectionView {
    const policy = this.getPolicy();
    const version = this.currentVersion();
    const stats = this.readEffectiveness();
    if (!stats) {
      const lessons = [...policy.lessons];
      return { policy, lessons, evicted: [], chars: injectionChars(lessons), version };
    }
    // 裁剪 + 机械守卫：预算上限成立且 lessons+evicted=全量（不静默丢弃）。
    const sel = selectInjections(policy.lessons, this.injectionBudget, stats);
    const g = UpdateService.enforceInjectionBudget(policy.lessons, sel, this.injectionBudget);
    return { policy, lessons: g.lessons, evicted: g.evicted, chars: g.chars, version };
  }

  /** π'：被下一轮 Act 消费。 */
  getPolicy(): Policy {
    return this.repo.getCurrent().policy;
  }

  /** 只读暴露注入预算（返回拷贝，调用方改不动内部状态）。 */
  getInjectionBudget(): InjectionBudget {
    return { maxLessons: this.injectionBudget.maxLessons, maxChars: this.injectionBudget.maxChars };
  }

  /** 当前 π 的版本号（无版本时为 0）。注入记账用它标注「读到的是哪一版」。 */
  currentVersion(): number {
    return this.repo.getCurrent().version;
  }

  /**
   * 单一版本写入点：版本号 = 当前最大 + 1（单调递增由这里机械保证），
   * parent_version = 内容来源（applyUpdate 指向被替换的当前版；rollback 指向
   * 目标版——留痕「这条内容来自哪一版」）。返回新版本号。
   *
   * 单调性守卫：新版本号必须严格等于 parentVersion + 1。任何回退或跳号
   * 都在此抛错——版本号是「可审计、可回滚」的机械保证，不能静默放行。
   */
  private commitVersion(policy: Policy, parentVersion: number, sourceJudgment: string | null): number {
    const next = parentVersion + 1;
    const written = this.repo.insertVersion(policy, parentVersion, sourceJudgment);
    if (written !== next) {
      throw new Error(`POLICY_VERSION_MONOTONIC:expected=${next} actual=${written}`);
    }
    return written;
  }

  /**
   * source_judgment 归一化与守卫：版本溯源字段不能是「空留痕」或「自述通过」。
   * - 空串/纯空白 = 没有判决来源，归一化为 null（与「不带 sourceJudgment」同义，
   *   绝不落一条空字符串假装留痕）；
   * - 自称 judge:run: 前缀但 run id 非法（非正整数）= 自述通过冒充判决，抛错拒绝；
   * - 其余前缀（tool_outcome: / rsi: / run-… 等）是既有调用方的合法非判决溯源，放行。
   */
  private static normalizeSourceJudgment(sourceJudgment: string | undefined | null): string | null {
    const s = sourceJudgment?.trim();
    if (!s) return null;
    // 只有自称 judge:run: 前缀的串才按判决溯源校验；其余前缀是既有调用方的
    // 合法非判决溯源（tool_outcome: / rsi: / run-… 等），原样放行。
    const m = /^judge:run:(\d+)(?::|$)/.exec(s);
    if (s.startsWith('judge:run:') && !m) {
      throw new Error(`POLICY_SOURCE_JUDGMENT_INVALID:${s.slice(0, 80)}`);
    }
    return s;
  }


  /**
   * Update 步骤：把判决 r 的增量并入 π → π'。
   * 每次修改产生新版本（可回滚、可审计）。addLessons 自动去重。
   */
  applyUpdate(increment: PolicyIncrement, sourceJudgment?: string): Policy {
    const { policy: current, version } = this.repo.getCurrent();
    const next: Policy = {
      lessons: this.mergeLessons(current.lessons, increment),
      thresholds: { ...current.thresholds, ...(increment.setThresholds ?? {}) },
    };
    if (increment.setLessonStatus) next.lessonStatus = { ...current.lessonStatus, ...increment.setLessonStatus };
    // parent = 当前版（内容来源 = 被替换的这版）；sourceJudgment 经守卫归一化：
    // 空串=无判决来源 → null；judge:run:* 但 id 非法 → 抛错（不许自述通过冒充判决）。
    this.commitVersion(next, version, UpdateService.normalizeSourceJudgment(sourceJudgment));
    return next;
  }

  /**
   * 从一次 Judge 判决中学习：只有 fail 判据才产生经验（pass 不产生噪声）。
   *
   * 与旧实现的区别：旧版只要「有工具失败」就写同一条模板；这里经验由
   * 具体判据决定，因此不同失败模式得到不同指导，且 source_judgment 指向
   * judge run id，可回溯「这条经验是哪次判决教出来的」。
   *
   * @returns 新 π；无 fail 判据时返回 null（不产生无意义的版本）。
   */
  applyFromJudge(run: JudgeRunResult, runId: number): Policy | null {
    const failed = run.verdicts.filter((v) => v.status === 'fail');
    if (failed.length === 0) return null;

    const seen = new Set<string>();
    const addLessons: string[] = [];
    for (const v of failed) {
      const lesson = CRITERION_LESSON[v.criterion];
      if (!lesson || seen.has(lesson)) continue;
      seen.add(lesson);
      addLessons.push(lesson);
    }
    // r→π' 判决溯源：版本必须由真实 judge run id 驱动。run.runId 是 Judge 落库后
    // 回填的行 id；缺省时退化到显式 runId 参数。两者都没有（=0）说明调用方没有真实
    // 判决——这是自述通过，不是判决驱动，拒绝产版本（返回 null，不写 source_judgment）。
    const judgeRunId = run.runId ?? runId;
    if (!Number.isFinite(judgeRunId) || judgeRunId <= 0) return null;
    const reason = `judge:run:${judgeRunId}:${failed.map((v) => v.criterion).join(',')}`;
    // OFF：无新经验则不产版本（函数级等价官方）；ON：按失败判据调整阈值（clamp 兜底）。
    if (!rsiReleaseOn()) return addLessons.length ? this.applyUpdate({ addLessons }, reason) : null;
    const delta = rateThresholdDelta(failed, run.verdicts, this.repo.getCurrent().policy.thresholds?.minToolSuccessRate ?? 0.6);
    if (addLessons.length === 0 && delta === null) return null; // 无经验且阈值不动 ⇒ 不产版本
    return this.applyUpdate({ addLessons, ...(delta === null ? {} : { setThresholds: { minToolSuccessRate: delta } }) }, reason);
  }

  /** C3 跨代两阶段对账（实现见 governance/crossgen-reconcile.ts，D-57）。 */
  reconcileCrossGenerationRollback(
    verdictOf: (judgeRunId: number) => 'improved' | 'not_improved' | 'undecidable' | 'refused' | null,
  ): { rolledBack: boolean; judgeRunId?: number; verdict?: string; version?: number } {
    return reconcileCrossGenerationRollbackImpl({
      listVersions: () => this.repo.listVersions(),
      currentVersion: () => this.repo.getCurrent().version,
      rollbackTo: (v) => this.rollbackTo(v),
    }, verdictOf);
  }

  /** 把一次判决换算成可读的经验增量  /** 把一次判决换算成可读的经验增量（供展示/测试，不落库）。 */
  lessonsFor(run: JudgeRunResult): string[] {
    const out: string[] = [];
    for (const v of run.verdicts) {
      if (v.status !== 'fail') continue;
      const lesson = CRITERION_LESSON[v.criterion];
      if (lesson && !out.includes(lesson)) out.push(lesson);
    }
    return out;
  }

  /**
   * 回滚：以「追加一个内容等于目标版本的新版本」回到某次历史 π。
   * 历史不可变（不删除），回滚本身也是一条可审计记录。
   *
   * 版本号单调递增：回滚不回退版本号，而是产生 currentVersion + 1 的新版本，
   * 其内容等于目标版本快照、parent_version = 目标版本（内容来源）—— 留痕且可审计。
   * 回滚到当前版本是 no-op（不产生新版本）；内容与当前一致时同样 no-op
   * （既有去重语义，不制造重复版本）。
   */
  rollbackTo(version: number): Policy {
    const target = this.repo.getVersion(version);
    if (!target) throw new Error(`POLICY_VERSION_NOT_FOUND:${version}`);
    const { policy: current, version: currentVersion } = this.repo.getCurrent();
    // 目标就是当前版本：no-op，不产生新版本。
    if (currentVersion === version) return current;
    // 目标内容 == 当前内容：去重语义，不制造重复版本（版本号不动）。
    if (policyContentEqual(target, current)) return current;
    // 前滚：新版本号 = 当前最大 + 1（单调递增）；parent = 目标版本（内容来源）。
    // 这里不走 commitVersion 的 parent+1 守卫：回滚的 parent = 目标版本（内容来源），
    // 不是「上一版」——版本号仍由 repo 机械保证 = 当前最大 + 1。
    // source_judgment = rolled_back 留痕：回滚动作本身是一条可审计记录，
    // `rolled_back` 是回滚动作的机械标记（audit/事后评估据此区分「回滚产生的
    // 版本」与「判决驱动的版本」）；前缀保留 from-vX-to-vY 的溯源信息。
    const next = this.repo.insertVersion(target, version, `rollback:from-v${currentVersion}-to-v${version}`);
    if (next !== currentVersion + 1) {
      throw new Error(`POLICY_VERSION_MONOTONIC:expected=${currentVersion + 1} actual=${next}`);
    }
    return target;
  }

  listVersions(): PolicyVersionRow[] {
    return this.repo.listVersions();
  }

  getVersion(version: number): Policy | undefined { return this.repo.getVersion(version); } // P2：探针快照（只读）

  /**
   * 读排序依据。任何异常都收敛成 null（= 退化全量注入）：
   * 有效性数据源故障不该让本轮注入变成空集，更不把异常抛进 agent 主循环。
   */
  private readEffectiveness(): LessonStat[] | null {
    const provider = this.effectivenessProvider
      ?? (this.judgeRepo ? () => this.judgeRepo!.lessonEffectiveness() : null);
    if (!provider) return null;
    try {
      return provider();
    } catch {
      return null;
    }
  }

  private mergeLessons(current: string[], increment: PolicyIncrement): string[] {
    const out = [...current];
    for (const lesson of increment.addLessons ?? []) {
      const trimmed = lesson.trim();
      if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    }
    for (const lesson of increment.removeLessons ?? []) {
      const idx = out.indexOf(lesson.trim());
      if (idx >= 0) out.splice(idx, 1);
    }
    if (out.length <= MAX_LESSONS) return out;
    return this.evict(out, out.length - MAX_LESSONS, this.repo.getCurrent().policy.lessonStatus);
  }

  /**
   * 超限淘汰：先按经验状态（superseded / contradicted）显式标记优先丢弃；
   * 其余按「注入后通过率」（Laplace 平滑）从低到高淘汰，无有效性数据时
   * 退化为 FIFO（保持历史行为）。有证据时绝不按年龄淘汰最有效的经验。
   */
  private evict(current: string[], overflow: number, status?: Record<string, LessonStatus>): string[] {
    const marked = evictMarkedLessons(current, overflow, status);
    if (marked.overflow <= 0) return marked.lessons;
    const stats = this.readEffectiveness() ?? [];
    const scores = new Map(stats.map((s) => [s.lesson, lessonScore(s.passes, s.fails)]));
    const victims = new Set(
      [...marked.lessons]
        .sort((a, b) => (scores.get(a) ?? 0.5) - (scores.get(b) ?? 0.5))
        .slice(0, marked.overflow),
    );
    return marked.lessons.filter((lesson) => !victims.has(lesson));
  }
}
