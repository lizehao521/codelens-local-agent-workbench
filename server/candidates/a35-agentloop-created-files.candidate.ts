import { describe, expect, it } from 'vitest';
import { selectCreatedFiles, selectFilesToSnapshot } from '../src/services/agent/agent-loop.service.js';

/**
 * A-3.5 督导判据：AgentLoop 核心纯函数。
 *
 * A35-A-2（红基线）：fs.write 的 overwrite/append 对「不存在的路径」也会创建文件
 * （fs-write.tool.ts: writeFile/appendFile 在缺失时创建），但 selectCreatedFiles
 * 只认 operation='create'。createdFiles 是 checkpoint.captureAfter 的「新文件补偿」
 * 白名单——漏掉的文件在审计/续跑/撤销里全部隐形。修复：把 overwrite/append 也纳入候选，
 * 由 captureAfter 的「执行后确实存在 && 不在 before 清单」二次判定兜底（不会误记既有文件）。
 */

function item(op: string, path = 'src/new.ts', toolName = 'fs.write') {
  return { toolCall: { tool_name: toolName }, args: { operation: op, path } };
}

describe('A-3.5 AgentLoop 纯函数判据', () => {
  // ===== A35-A-2：overwrite/append 也创建新文件，必须进 createdFiles 候选 =====
  it('A35-A-2: overwrite 创建的路径必须进 createdFiles', () => {
    expect(selectCreatedFiles([item('overwrite')])).toContain('src/new.ts');
  });
  it('A35-A-2b: append 创建的路径必须进 createdFiles', () => {
    expect(selectCreatedFiles([item('append', 'log.txt')])).toContain('log.txt');
  });

  // ===== 回归保护 =====
  it('回归: create 仍进 createdFiles', () => {
    expect(selectCreatedFiles([item('create')])).toContain('src/new.ts');
  });
  it('回归: 非创建类操作（delete/purge/rename/replace）不进 createdFiles', () => {
    for (const op of ['delete', 'purge', 'rename', 'replace']) {
      expect(selectCreatedFiles([item(op)]), `${op} 不应进 createdFiles`).not.toContain('src/new.ts');
    }
  });
  it('回归: 非 fs.write 工具不进 createdFiles', () => {
    expect(selectCreatedFiles([item('create', 'x', 'fs.read')])).toEqual([]);
  });
  it('回归: 空/非字符串 path 被忽略', () => {
    expect(selectCreatedFiles([{ toolCall: { tool_name: 'fs.write' }, args: { operation: 'create', path: '   ' } }])).toEqual([]);
    expect(selectCreatedFiles([{ toolCall: { tool_name: 'fs.write' }, args: { operation: 'create', path: 123 } }])).toEqual([]);
  });
  it('回归: selectFilesToSnapshot 仍收集 path 与 newPath', () => {
    const items = [{ toolCall: { tool_name: 'fs.write' }, args: { operation: 'rename', path: 'a', newPath: 'b' } }];
    expect(selectFilesToSnapshot(items)).toEqual(['a', 'b']);
  });
});
