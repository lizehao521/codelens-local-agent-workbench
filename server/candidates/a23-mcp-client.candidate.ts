import { describe, expect, it } from 'vitest';
import { isAllowedMcpCommand } from '../src/validators/mcp-command.js';
import { McpConfigStore, type McpServerConfig } from '../src/services/mcp/mcp-config.store.js';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const newStore = () => new McpConfigStore(join(mkdtempSync(join(tmpdir(), 'a23-')), 'mcp.json'));

describe('A-2.3 MCP Client 判据', () => {
  // ===== mcp-command.ts：命令校验绕过 =====
  it('A23-B-5: 拒绝 Windows ADS 绕过（绝对路径 cmd.exe:evil）', () => {
    for (const c of ['C:\\Windows\\System32\\cmd.exe:evil', '/usr/bin/bash:evil', 'C:\\x\\powershell.exe:stream']) {
      expect(isAllowedMcpCommand(c).ok, `${c} 必须被拒绝`).toBe(false);
    }
  });

  it('A23-B-6: 拒绝 Windows 尾随点绕过（绝对路径 cmd.exe.）', () => {
    for (const c of ['C:\\Windows\\System32\\cmd.exe.', 'C:\\x\\cmd.exe ', '/bin/bash.']) {
      expect(isAllowedMcpCommand(c).ok, `${c} 必须被拒绝`).toBe(false);
    }
  });

  it('A23-B-7: 拒绝绝对路径下的高危 Unix 解释器', () => {
    for (const c of ['/usr/bin/perl', '/usr/bin/ruby', '/usr/bin/php', '/usr/bin/tclsh', '/usr/bin/lua', '/usr/bin/wish']) {
      expect(isAllowedMcpCommand(c).ok, `${c} 必须被拒绝`).toBe(false);
    }
  });

  // ===== mcp-config.store.ts：数据完整性 =====
  it('A23-B-2: load 拒绝缺必填字段的畸形配置条目', () => {
    const s = newStore();
    const file = (s as unknown as { file: string }).file;
    writeFileSync(file, JSON.stringify({ servers: [
      { id: 'good', name: 'g', command: 'node', args: [], env: {}, enabled: true },
      { id: 'bad', name: 'x' }, // 缺 command/args/env/enabled
    ] }));
    const loaded = s.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('good');
  });

  it('A23-B-1: save 使用原子替换，目标文件始终是完整 JSON 且无 .tmp 残留', () => {
    const s = newStore();
    const file = (s as unknown as { file: string }).file;
    s.add({ id: 'a', name: 'a', command: 'node', args: [], env: {} });
    s.add({ id: 'b', name: 'b', command: 'npx', args: [], env: {} });
    // 目标文件可解析且完整
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    expect(parsed.servers).toHaveLength(2);
    // 原子写：同目录不应残留临时文件
    const dir = file.slice(0, file.lastIndexOf('/'));
    const leftovers = readdirSync(dir).filter((f) => f.includes('.tmp'));
    expect(leftovers).toHaveLength(0);
  });

  it('A23-B-4: patch 不得注入原型污染键', () => {
    const s = newStore();
    s.add({ id: 'p', name: 'p', command: 'node', args: [], env: {}, enabled: false });
    s.patch('p', JSON.parse('{"__proto__":{"polluted":true},"enabled":true}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(s.get('p')?.enabled).toBe(true); // 合法字段仍生效
  });

  // ===== 回归保护 =====
  it('回归: 合法命令仍放行', () => {
    for (const c of ['node', 'npx', 'uvx', 'python3', '/usr/local/bin/my-mcp-server']) {
      expect(isAllowedMcpCommand(c).ok, `${c} 应放行`).toBe(true);
    }
  });

  it('回归: 既有危险解释器仍拒绝', () => {
    for (const c of ['cmd', 'powershell', 'bash', 'C:\\Windows\\System32\\cmd.exe', 'cscript.exe', 'node && whoami']) {
      expect(isAllowedMcpCommand(c).ok, `${c} 必须拒绝`).toBe(false);
    }
  });

  it('回归: add/get/remove 正常', () => {
    const s = newStore();
    s.add({ id: 'x', name: 'x', command: 'node', args: [], env: {} });
    expect(s.get('x')?.command).toBe('node');
    expect(s.remove('x')).toBe(true);
    expect(s.get('x')).toBeUndefined();
  });
});
