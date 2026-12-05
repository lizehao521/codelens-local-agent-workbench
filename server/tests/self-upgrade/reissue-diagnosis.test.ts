/**
 * reissue-no-diagnosis 判据：跨运行重派必须能看到上一轮 diag。
 * 反向：任务前缀不得串线；无匹配不得返回空字符串冒充诊断。
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPriorDiagnosis } from '../../scripts/self-upgrade-loop.js';

describe('loadPriorDiagnosis（跨运行诊断注入）', () => {
  it('选最大 attempt（数字序，不是字典序），且不串到同前缀任务', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-diag-'));
    writeFileSync(path.join(dir, 'diag-taskA-1.txt'), 'old');
    writeFileSync(path.join(dir, 'diag-taskA-3.txt'), 'latest-three');
    writeFileSync(path.join(dir, 'diag-taskA-12.txt'), 'twelve');
    writeFileSync(path.join(dir, 'diag-taskB-2.txt'), 'other-task');
    const a = loadPriorDiagnosis(dir, 'taskA');
    expect(a).not.toBeNull();
    expect(a!.file).toBe('diag-taskA-12.txt');
    expect(a!.text).toContain('【上一轮跨运行诊断');
    expect(a!.text).toContain('twelve');
    expect(a!.text).not.toContain('other-task');
    const b = loadPriorDiagnosis(dir, 'taskB');
    expect(b!.file).toBe('diag-taskB-2.txt');
  });

  it('无匹配/目录不存在 → null，不抛、不以空串冒充诊断', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-diag-'));
    expect(loadPriorDiagnosis(dir, 'taskA')).toBeNull();
    expect(loadPriorDiagnosis(path.join(dir, 'missing'), 'taskA')).toBeNull();
  });
});