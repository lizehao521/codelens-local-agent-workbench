/**
 * 判据 · rsi-tick 待采纳候选读数（P0-2 / S3 / Judge / C1）
 *
 * 缺陷背景：`scripts/rsi-tick.mjs` 只按「spec 文件名对应的题不在 doneIds」判断候选，
 * 完全不读 spec.status。于是历史死题——`code-search-pattern-trim`（A3_NOT_RED，判据现状
 * 就绿，Round 9 作废）与 `glob-depth-silent-truncate`（DEAD_TOPIC_ALREADY_FIXED，远端合并
 * 已修复，Round 13 作废）——仍被算成待采纳候选，报出 candidates=2。
 *
 * 为什么这是缺陷而不是口径偏好：rsi-tick 是迭代开始前的 D0 体检。把已作废的死题算成
 * 「待采纳」，下一个 π 会去领一道判据早已满足的题，Act 空转；读数替死题说了谎。
 *
 * 本判据钉住唯一口径（已抽成纯函数 scripts/lib/candidate-stats.mjs，脚本行为不变）：
 *   - status === 'rejected'                              → 已作废，count 进 rejectedSpecFiles，绝不算候选；
 *   - status === undefined（旧 spec 无此字段，向后兼容）或 'candidate' → 可能计候选；
 *   - 但对应题 id 已在 doneIds → 只是历史残留，记 done，不算候选（两者叠加）。
 * 用注入的 spec 列表做纯函数断言，不依赖真实固定文件数。
 */
import { describe, expect, it } from 'vitest';
import { computeCandidateStats } from '../../../scripts/lib/candidate-stats.mjs';

const spec = (file: string, status?: string) => ({ file, status });

describe('rejected spec 绝不算候选（核心反向断言）', () => {
  it('单个 rejected spec：candidates=0，归入 rejectedSpecFiles', () => {
    const r = computeCandidateStats([spec('dead.spec.json', 'rejected')], new Set());
    // 反向：若脚本把 rejected 误当候选，这里会读到 1 而断言失败。
    expect(r.candidates).toBe(0);
    expect(r.candidateSpecFiles).toEqual([]);
    expect(r.rejectedSpecFiles).toEqual(['dead.spec.json']);
  });

  it('真实缺陷复现：两道死题 + 若干已完成题 → candidates 必须为 0', () => {
    const specs = [
      spec('code-search-pattern-trim.spec.json', 'rejected'),
      spec('glob-depth-silent-truncate.spec.json', 'rejected'),
      spec('done-a.spec.json'), // 已完成且无 status（历史残留）
      spec('done-b.spec.json'),
    ];
    const doneIds = new Set(['done-a', 'done-b']);
    const r = computeCandidateStats(specs, doneIds);
    expect(r.candidates).toBe(0);
    expect(r.rejectedCount).toBe(2);
    expect(r.doneCount).toBe(2);
  });
});

describe('status 缺省或 candidate 才计候选（向后兼容）', () => {
  it('status 缺省（undefined）计入候选', () => {
    const r = computeCandidateStats([spec('legacy.spec.json')], new Set());
    expect(r.candidates).toBe(1);
    expect(r.candidateSpecFiles).toEqual(['legacy.spec.json']);
  });

  it("status==='candidate' 计入候选", () => {
    const r = computeCandidateStats([spec('live.spec.json', 'candidate')], new Set());
    expect(r.candidates).toBe(1);
    expect(r.candidateSpecFiles).toEqual(['live.spec.json']);
  });

  it('未知 status 保守忽略：既不算候选也不算作废', () => {
    const r = computeCandidateStats([spec('weird.spec.json', 'archived')], new Set());
    expect(r.candidates).toBe(0);
    expect(r.rejectedCount).toBe(0);
    expect(r.doneCount).toBe(0);
  });
});

describe('rejectedSpecFiles 计数正确', () => {
  it('多道 rejected 精确计数，且不混入候选', () => {
    const specs = [
      spec('a.spec.json', 'rejected'),
      spec('b.spec.json', 'rejected'),
      spec('c.spec.json', 'candidate'),
      spec('d.spec.json'),
    ];
    const r = computeCandidateStats(specs, new Set());
    expect(r.rejectedCount).toBe(2);
    expect(r.rejectedSpecFiles).toEqual(['a.spec.json', 'b.spec.json']);
    expect(r.candidates).toBe(2); // c（candidate）+ d（undefined）
    expect(r.total).toBe(4);
  });
});

describe('已完成但无 status 的 spec 不被误算为候选（doneIds 与 status 叠加）', () => {
  it('doneIds 过滤叠加：已完成无 status 归 done，未完成无 status 才算候选', () => {
    const specs = [
      spec('done-no-status.spec.json'), // undefined + done → 不算候选
      spec('pending-no-status.spec.json'), // undefined + 未 done → 候选
    ];
    const r = computeCandidateStats(specs, new Set(['done-no-status']));
    expect(r.candidates).toBe(1);
    expect(r.candidateSpecFiles).toEqual(['pending-no-status.spec.json']);
    expect(r.doneSpecFiles).toEqual(['done-no-status.spec.json']);
    // 反向：已完成那题绝不能出现在候选里。
    expect(r.candidateSpecFiles.includes('done-no-status.spec.json')).toBe(false);
  });

  it('rejected 优先于 doneIds：题即便 done 也归 rejected，不进候选也不进 done', () => {
    const r = computeCandidateStats([spec('x.spec.json', 'rejected')], new Set(['x']));
    expect(r.rejectedSpecFiles).toEqual(['x.spec.json']);
    expect(r.candidateSpecFiles).toEqual([]);
    expect(r.doneSpecFiles).toEqual([]);
  });
});
