/**
 * 跨运行诊断注入：把上一轮（可能是上一次运行留下的）机械诊断找回来。
 *
 * 为什么单独成模块：self-upgrade-loop.ts 已顶到行数棘轮上限（只许缩不许涨），
 * 新逻辑必须落在新文件里，主循环文件才能保持行数净增为 0。
 *
 * 三条不变式（各对应一种真实坏法）：
 *   1. **前缀必须整段相等**：taskA 不得吃到 diag-taskB（串线比没有诊断更糟）。
 *   2. **按 attempt 数字序取最大**：diag-x-12 比 diag-x-3 新，字典序会选错。
 *   3. **无匹配返 null，绝不返空串**：空串会被下游当成「有反馈」而白白多算一轮。
 */
import path from 'node:path';
import { readdirSync, readFileSync, statSync } from 'node:fs';

export function loadPriorDiagnosis(workDir: string, taskId: string): { file: string; text: string } | null {
  try {
    const rows = readdirSync(workDir)
      .map((name) => {
        const m = /^diag-(.+)-(\d+)\.txt$/.exec(name);
        if (!m || m[1] !== taskId) return null;
        const file = path.join(workDir, name);
        let mtime = 0;
        try { mtime = statSync(file).mtimeMs; } catch { return null; }
        return { file, name, attempt: Number(m[2]), mtime };
      })
      .filter((x): x is { file: string; name: string; attempt: number; mtime: number } => x !== null);
    if (rows.length === 0) return null;
    rows.sort((a, b) => b.attempt - a.attempt || b.mtime - a.mtime);
    const pick = rows[0]!;
    return { file: pick.name, text: `【上一轮跨运行诊断 · 来自 ${pick.name}】\n${readFileSync(pick.file, 'utf8')}` };
  } catch {
    return null;
  }
}