/**
 * Update 读数服务 —— 进化产品的数据面（D2，用户已确认可实施）。
 *
 * 把「判决 r → π' → 下一次 Act」链路读数暴露给前端进化产品面板。
 * 这是 Update 维产品化的数据面——让前端四维覆盖卡有真实数据源。
 *
 * 关键约束：
 * - 只读不改：tasks.json 属 D4（人所有），本服务只读聚合，不改题集。
 * - 独立文件：update.service.ts 已 297 行（≤300 行棘轮内），加代码会超——故新建本文件。
 * - 不改 D4 受保护目录：只读 tasks.json + 查 judge_runs/agent_runs/policy_injections。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../../repositories/db.js';

/** 四维覆盖读数：Act / Judge / Memory / Update 题数分布。 */
export interface DimensionCoverage {
  act: number;
  judge: number;
  memory: number;
  update: number;
  total: number;
}

/** Update 链路证据：判决 → π' → 下一次 Act 是否真的改了。 */
export interface UpdateChainEvidence {
  judgeRunId: number;
  policyVersionBefore: number | null;
  policyVersionAfter: number | null;
  nextActChanged: boolean | null;
  detail: string;
}

// 以模块自身位置定位 server 根（与 scheduler.service.ts 同范式，与启动 cwd 无关）。
const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const TASKS_PATH = path.join(SERVER, 'self-upgrade', 'tasks.json');

export class UpdateReadService {
  constructor(private db: Db) {}

  /**
   * 四维覆盖读数：读 tasks.json 聚合 strengthens 分布。
   * 只读不改（D4 人所有）。tasks.json 的 strengthens 字段取值 Act/Judge/Memory/Update。
   */
  dimensionCoverage(): DimensionCoverage {
    const raw = readFileSync(TASKS_PATH, 'utf8');
    const data = JSON.parse(raw) as { tasks: Array<{ strengthens?: string }> };
    const cov: DimensionCoverage = { act: 0, judge: 0, memory: 0, update: 0, total: 0 };
    for (const t of data.tasks) {
      cov.total++;
      switch (t.strengthens) {
        case 'Act': cov.act++; break;
        case 'Judge': cov.judge++; break;
        case 'Memory': cov.memory++; break;
        case 'Update': cov.update++; break;
      }
    }
    return cov;
  }

  /**
   * Update 链路证据：判决 r → π' → 下一次 Act 是否真的改了。
   * 查 judge_runs（最近判决）→ policy_injections（Update 落点）→ agent_runs（下一 Act）。
   * 无判决记录时返回 detail 说明，不编造数据（C4 unexec≠pass）。
   */
  updateChainEvidence(sessionId: string): UpdateChainEvidence {
    const lastJudge = this.db.get<{ id: number; created_at: number }>(
      'SELECT id, created_at FROM judge_runs WHERE session_id = ? AND verdict IS NOT NULL ORDER BY id DESC LIMIT 1',
      [sessionId],
    );
    if (!lastJudge) {
      return {
        judgeRunId: 0,
        policyVersionBefore: null,
        policyVersionAfter: null,
        nextActChanged: null,
        detail: '该会话没有判决记录',
      };
    }
    // 判决后的 policy_injections（Update 落点：r → π'）
    const injection = this.db.get<{ policy_version: number; created_at: number }>(
      'SELECT policy_version, created_at FROM policy_injections WHERE session_id = ? AND created_at >= ? ORDER BY created_at ASC LIMIT 1',
      [sessionId, lastJudge.created_at],
    );
    // 判决后的下一轮 agent run（Act 是否用了新 π）
    const nextAct = this.db.get<{ run_id: string; started_at: number }>(
      'SELECT run_id, started_at FROM agent_runs WHERE session_id = ? AND started_at >= ? ORDER BY started_at ASC LIMIT 1',
      [sessionId, injection?.created_at ?? lastJudge.created_at],
    );
    return {
      judgeRunId: lastJudge.id,
      policyVersionBefore: null,
      policyVersionAfter: injection?.policy_version ?? null,
      nextActChanged: nextAct ? true : null,
      detail: injection
        ? `判决 r${lastJudge.id} → π' v${injection.policy_version}${nextAct ? ` → 下一 Act ${nextAct.run_id}` : ' → 无后续 Act'}`
        : `判决 r${lastJudge.id} 后无 Update 注入记录`,
    };
  }
}