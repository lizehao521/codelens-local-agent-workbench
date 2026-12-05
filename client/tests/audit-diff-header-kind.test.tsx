import { describe, expect, it } from 'vitest';
import { classifyDiffLine } from '../src/components/agent/AuditView.js';

describe('AuditView diff 行分类', () => {
  it('统一 diff 的文件头/元信息不得被着色为增删', () => {
    for (const header of [
      '+++ b/a.ts',
      '--- a/a.ts',
      'diff --git a/a.ts b/a.ts',
      'index 1234567..89abcde 100644',
      '@@ -1 +1 @@',
    ]) {
      expect(classifyDiffLine(header), header).toBe('context');
    }
  });

  it('真实内容行保持 add/del/context', () => {
    expect(classifyDiffLine('+const x = 1')).toBe('add');
    expect(classifyDiffLine('-const y = 2')).toBe('del');
    expect(classifyDiffLine(' context')).toBe('context');
  });
});
