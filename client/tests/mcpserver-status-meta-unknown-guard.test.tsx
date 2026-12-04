// R39 判据：McpZone 未知 server.status 查表兜底
// 缺陷：line 149 `const meta = STATUS_META[server.status]` + line 156 `meta.className`/`meta.label` 无兜底。
//       server.status 运行时未知值（后端枚举演进/脏数据）→ STATUS_META[unknown] = undefined → undefined.className 崩溃整个 MCP 列表。
// 修复方向：STATUS_META[server.status] ?? 兜底 meta。
// 反向断言：基线（未修复）渲染崩溃 → 文本不含 server 名；修复后渲染成功 → 含 server 名。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

vi.mock('../src/services/api', () => ({
  listMcpServers: vi.fn(async () => ({
    servers: [{ id: 's1', name: 'test-server', command: 'npx', args: [], status: 'unknown', tools: [] }],
  })),
  connectMcpServer: vi.fn(),
  createMcpServer: vi.fn(),
  deleteMcpServer: vi.fn(),
  disconnectMcpServer: vi.fn(),
}));

import { McpZone } from '../src/components/settings/McpZone';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(McpZone));
  });
  // 等 load() 的 listMcpServers then 链跑完
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('McpZone —— 未知 status 查表兜底（R39）', () => {
  it('server.status 未知时不崩溃（脏数据守卫）', async () => {
    await render();
    // 渲染成功才含 server 名；基线崩溃时为空/未完成 → 断言红
    expect(container.textContent ?? '').toContain('test-server');
  });
});