/**
 * update-inject-budget 判据：经验注入有预算上限，超限必须裁剪而非静默丢弃。
 *
 * 强化内核：π 的 lessons 存储上限 50 条（MAX_LESSONS），注入视图裁剪到
 * injectionBudget（默认 maxLessons=8 / maxChars=480）。
 *
 * 关键约束：
 * 1. getInjectableView 返回的 lessons 不超过 maxLessons（需 effectivenessProvider 提供排序依据才裁剪）
 * 2. 注入字符数不超过 maxChars
 * 3. 超限时裁剪（selectInjections），不是静默丢弃（不是空集）
 * 4. 被裁剪的经验进 evicted 列表（可见，不是消失）
 * 5. getPolicy() 永远返回完整 lessons（裁剪只发生在注入视图，不写回 policy）
 *
 * 注：getInjectableView 在无 effectivenessProvider 时退化全量注入（不裁剪）——
 * 这是实现的正确行为（无有效性数据不裁剪）。裁剪测试必须先 setEffectivenessProvider。
 */
import { describe, expect, it } from 'vitest';
import { UpdateService } from '../../src/services/agent/update.service.js';
import { createDb } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import type { LessonStat } from '../../src/services/agent/lesson-budget.js';

/** 给 svc 设一个 effectivenessProvider：所有经验 passes=1 fails=0（都有效，按文本排序）。 */
function withEffectiveness(svc: UpdateService, lessons: string[]): void {
  const stats: LessonStat[] = lessons.map((lesson) => ({ lesson, passes: 1, fails: 0, injected: 0 }));
  svc.setEffectivenessProvider(() => stats);
}

describe('update-inject-budget：超限裁剪而非静默丢弃', () => {
  it('注入视图 lessons 不超过 maxLessons（有有效性数据时裁剪）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const lessons: string[] = [];
    for (let i = 0; i < 20; i++) {
      svc.applyUpdate({ addLessons: [`lesson-${i}`] }, `judge:run:${i}:c`);
      lessons.push(`lesson-${i}`);
    }
    withEffectiveness(svc, lessons);
    const view = svc.getInjectableView();
    expect(view.lessons.length).toBeLessThanOrEqual(8);
  });

  it('注入字符数不超过 maxChars（有有效性数据时裁剪）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const lessons: string[] = [];
    for (let i = 0; i < 10; i++) {
      const lesson = `lesson-${i}-` + 'x'.repeat(100);
      svc.applyUpdate({ addLessons: [lesson] }, `judge:run:${i}:c`);
      lessons.push(lesson);
    }
    withEffectiveness(svc, lessons);
    const view = svc.getInjectableView();
    expect(view.chars).toBeLessThanOrEqual(480);
  });

  it('被裁剪的经验进 evicted 列表（可见，不是消失）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const lessons: string[] = [];
    for (let i = 0; i < 20; i++) {
      svc.applyUpdate({ addLessons: [`lesson-${i}`] }, `judge:run:${i}:c`);
      lessons.push(`lesson-${i}`);
    }
    withEffectiveness(svc, lessons);
    const view = svc.getInjectableView();
    // lessons + evicted = 全部 20 条（没有静默丢弃）
    expect(view.lessons.length + view.evicted.length).toBe(20);
    // 反向：20 条经验必须被裁剪到预算内，不是全量注入
    expect(view.lessons.length).not.toBe(20);
    // 反向：裁剪后不是空集，被裁的经验必须可见而不是被静默丢弃
    expect(view.lessons).not.toEqual([]);
  });

  it('getPolicy 永远返回完整 lessons（裁剪不写回 policy）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    for (let i = 0; i < 20; i++) {
      svc.applyUpdate({ addLessons: [`lesson-${i}`] }, `judge:run:${i}:c`);
    }
    const policy = svc.getPolicy();
    expect(policy.lessons.length).toBe(20); // 完整 20 条，不是裁剪后的 8 条
  });

  it('setInjectionBudget 改变预算后按新预算裁剪', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const lessons: string[] = [];
    for (let i = 0; i < 20; i++) {
      svc.applyUpdate({ addLessons: [`lesson-${i}`] }, `judge:run:${i}:c`);
      lessons.push(`lesson-${i}`);
    }
    withEffectiveness(svc, lessons);
    // 默认 8 条
    expect(svc.getInjectableView().lessons.length).toBeLessThanOrEqual(8);
    // 调到 3 条
    svc.setInjectionBudget({ maxLessons: 3, maxChars: 480 });
    const view = svc.getInjectableView();
    expect(view.lessons.length).toBeLessThanOrEqual(3);
    // 仍然不丢弃：lessons + evicted = 20
    expect(view.lessons.length + view.evicted.length).toBe(20);
  });

  it('空 policy 注入视图 lessons 为空，chars=0', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const view = svc.getInjectableView();
    expect(view.lessons).toEqual([]);
    expect(view.chars).toBe(0);
    expect(view.evicted).toEqual([]);
  });

  it('getInjectionBudget 返回预算拷贝（外部改不动内部状态）', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const svc = new UpdateService(db);
    const budget = svc.getInjectionBudget();
    budget.maxLessons = 999; // 外部改拷贝
    const view = svc.getInjectableView();
    // 无 provider 时退化全量注入，但 lessons 为空（空 policy）
    expect(view.lessons).toEqual([]);
    // 内部预算没被改：getInjectionBudget 返回的仍是默认
    expect(svc.getInjectionBudget().maxLessons).toBe(8);
  });
});