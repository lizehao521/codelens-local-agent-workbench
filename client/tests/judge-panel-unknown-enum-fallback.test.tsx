// @vitest-environment jsdom
// Round 33（全栈·前端）：判据塔面板未知枚举不得让面板崩溃或渲染空白。
//   - 未知复算 outcome：原实现 `REPLAY_LABEL[result.outcome]` 得 undefined，随后 `.tone` 抛 TypeError；
//   - 未知判决 status：原实现 `STATUS_LABEL[v.status]` 得 undefined，渲染成空白。
// 抽出纯函数 replayBadgeMeta / criterionStatusLabel 后可单测兜底行为。
import { describe, expect, it } from 'vitest';
import {
  replayBadgeMeta,
  criterionStatusLabel,
} from '../src/components/agent/JudgePanelModal';

describe('JudgePanelModal 未知枚举兜底', () => {
  it('已知复算结果文案与颜色保持不变', () => {
    expect(replayBadgeMeta('reproduced')).toEqual({ text: '复算一致', tone: 'text-success' });
    expect(replayBadgeMeta('mismatch')).toEqual({ text: '复算不符', tone: 'text-danger' });
    expect(replayBadgeMeta('unreproducible')).toEqual({ text: '无法复算', tone: 'text-text-tertiary' });
  });

  it('未知复算结果返回兜底文案且不抛', () => {
    let meta: { text: string; tone: string } | undefined;
    expect(() => {
      meta = replayBadgeMeta('future_outcome');
    }).not.toThrow();
    expect(meta).toEqual({ text: '未知复算结果', tone: 'text-text-tertiary' });
  });

  it('已知判决 status 文案保持不变', () => {
    expect(criterionStatusLabel('pass')).toBe('通过');
    expect(criterionStatusLabel('fail')).toBe('失败');
    expect(criterionStatusLabel('unexec')).toBe('未执行');
  });

  it('未知判决 status 不返回 undefined（不得渲染空白）', () => {
    const label = criterionStatusLabel('future_status');
    expect(label).toBeDefined();
    expect(label).not.toBeUndefined();
    expect(label.length).toBeGreaterThan(0);
  });
});
