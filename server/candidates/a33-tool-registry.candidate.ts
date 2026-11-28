import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/services/tools/registry.service.js';
import type { ToolDefinition } from '../src/types/tool.js';

function def(name: string, source: 'builtin' | 'mcp' = 'builtin', mcpServerId?: string): ToolDefinition {
  return {
    name, wireName: name.replace(/\./g, '_'), displayName: name,
    category: source === 'mcp' ? 'mcp' : 'compute', description: name,
    inputSchema: { type: 'object', properties: {} },
    handler: async () => ({ ok: true, summary: 'stub' }),
    timeoutMs: 5000, risk: 'low', approvalMode: 'none',
    enabled: () => true, source, idempotent: true, maxResultChars: 4000,
    ...(mcpServerId ? { mcpServerId } : {}),
  } as ToolDefinition;
}
const ctx = { sandboxRoot: '/tmp', mcpConnected: true };

describe('A-3.3 工具注册表判据', () => {
  // ===== A33-B-1：MCP 重连 overwrite 不得抹除用户显式禁用 =====
  it('A33-B-1: overwrite 保留用户对同名工具的禁用决策', () => {
    const reg = new ToolRegistry();
    reg.register(def('mcp.srv.tool', 'mcp', 'srv'));
    reg.setEnabled('mcp.srv.tool', false);
    expect(reg.isEnabled(reg.get('mcp.srv.tool')!, ctx)).toBe(false);
    // MCP 重连，overwrite 同名工具定义
    reg.register(def('mcp.srv.tool', 'mcp', 'srv'), { overwrite: true });
    expect(reg.isEnabled(reg.get('mcp.srv.tool')!, ctx), '重连后用户禁用仍应生效').toBe(false);
  });

  // ===== 回归保护 =====
  it('回归: 新工具注册默认启用', () => {
    const reg = new ToolRegistry();
    reg.register(def('fs.read'));
    expect(reg.isEnabled(reg.get('fs.read')!, ctx)).toBe(true);
  });

  it('回归: setEnabled(true) 正常启用', () => {
    const reg = new ToolRegistry();
    reg.register(def('fs.read'));
    reg.setEnabled('fs.read', false);
    expect(reg.isEnabled(reg.get('fs.read')!, ctx)).toBe(false);
    reg.setEnabled('fs.read', true);
    expect(reg.isEnabled(reg.get('fs.read')!, ctx)).toBe(true);
  });

  it('回归: overwrite 仍替换工具定义（新 description 生效）', () => {
    const reg = new ToolRegistry();
    reg.register({ ...def('fs.read'), description: 'old' });
    reg.register({ ...def('fs.read'), description: 'new' }, { overwrite: true });
    expect(reg.get('fs.read')?.description).toBe('new');
  });

  it('回归: unregisterByMcpServer 清除工具及其禁用态', () => {
    const reg = new ToolRegistry();
    reg.register(def('mcp.srv.tool', 'mcp', 'srv'));
    reg.setEnabled('mcp.srv.tool', false);
    expect(reg.unregisterByMcpServer('srv')).toBe(1);
    expect(reg.get('mcp.srv.tool')).toBeUndefined();
  });
});
