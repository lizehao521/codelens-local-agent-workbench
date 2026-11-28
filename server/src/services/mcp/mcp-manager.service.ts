/**
 * MCP manager: Client lifecycle per server (stdio only — remote MCP is out of
 * scope, spec 3). Spawn uses shell:false; the LLM key is never inherited.
 * Connection failures never affect builtin tools (AC-12 / S-5).
 */

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { ToolRegistry } from '../tools/registry.service.js';
import type { McpConfigStore, McpServerConfig } from './mcp-config.store.js';
import { adaptMcpTool } from './mcp-tool-adapter.js';

export type McpStatus = 'disconnected' | 'connecting' | 'connected' | 'failed';

interface LiveServer {
  client: Client;
  transport: StdioClientTransport;
  tools: string[];
}

export class McpManagerService {
  private readonly live = new Map<string, LiveServer>();
  /** A23-A-1：同一 serverId 的并发 connect 串行化，避免重复 spawn 导致子进程泄漏。 */
  private readonly connecting = new Map<string, Promise<{ status: McpStatus; tools: string[]; error?: string }>>();

  constructor(
    private readonly store: McpConfigStore,
    private readonly registry: ToolRegistry,
  ) {}

  isConnected(serverId: string): boolean {
    return this.live.has(serverId);
  }

  /** Canonical tool names currently registered for a connected server. */
  toolsOf(serverId: string): string[] {
    return this.live.get(serverId)?.tools ?? [];
  }

  statusOf(serverId: string): McpStatus {
    return this.live.has(serverId) ? 'connected' : 'disconnected';
  }

  /** Connects (or reconnects) a server and registers its tools. */
  async connect(serverId: string): Promise<{ status: McpStatus; tools: string[]; error?: string }> {
    // A23-A-1：同一 serverId 的并发调用复用同一个 in-flight Promise，避免两个调用都通过
    // live.has 检查后各自 spawn 子进程（第一个 client 泄漏成僵尸进程）。
    const inFlight = this.connecting.get(serverId);
    if (inFlight) return inFlight;
    const task = this.#connectOnce(serverId);
    this.connecting.set(serverId, task);
    try {
      return await task;
    } finally {
      this.connecting.delete(serverId);
    }
  }

  async #connectOnce(serverId: string): Promise<{ status: McpStatus; tools: string[]; error?: string }> {
    const config: McpServerConfig | undefined = this.store.get(serverId);
    if (!config) return { status: 'failed', tools: [], error: 'MCP_SERVER_NOT_FOUND' };
    if (this.live.has(serverId)) {
      return { status: 'connected', tools: this.live.get(serverId)!.tools };
    }
    let transport: StdioClientTransport | undefined;
    try {
      transport = new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: { ...scrubEnv(process.env), ...config.env },
        cwd: config.cwd,
        stderr: 'ignore',
      });
      const client = new Client({ name: 'codelens-agent', version: '2.0.0' });
      await client.connect(transport);
      const listed = await client.listTools();
      const tools: string[] = [];
      for (const tool of listed.tools) {
        const def = adaptMcpTool(serverId, tool, this);
        if (def) {
          this.registry.register(def, { overwrite: true });
          tools.push(def.name);
        }
      }
      this.live.set(serverId, { client, transport, tools });
      transport = undefined; // 所有权移交 live，finally 不再关闭
      return { status: 'connected', tools };
    } catch (err) {
      // A23-A-3：connect 在 transport.start() spawn 子进程后失败时，必须关闭 transport，
      // 否则子进程成为孤儿占用资源。SDK 的 Client.connect() 内部会调 transport.start()。
      if (transport) {
        try { await transport.close(); } catch { /* best-effort */ }
      }
      // A23-A-2：失败时回滚本次已注册的工具，避免部分注册残留污染注册表。
      this.registry.unregisterByMcpServer(serverId);
      const message = err instanceof Error ? err.message : String(err);
      return { status: 'failed', tools: [], error: message.slice(0, 300) };
    }
  }

  /** Disconnects and unregisters the server's tools (they vanish for the model). */
  async disconnect(serverId: string): Promise<{ status: McpStatus; tools: string[] }> {
    const live = this.live.get(serverId);
    if (live) {
      try {
        await live.client.close();
      } catch {
        // transport teardown is best-effort
      }
      this.live.delete(serverId);
    }
    this.registry.unregisterByMcpServer(serverId);
    return { status: 'disconnected', tools: [] };
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ content: Array<Record<string, unknown>>; isError: boolean }> {
    const live = this.live.get(serverId);
    if (!live) throw new Error(`MCP server ${serverId} is not connected`);
    const result = await live.client.callTool({ name: toolName, arguments: args }, { signal });
    return { content: result.content ?? [], isError: result.isError === true };
  }

  /** Health snapshot for GET /api/health. */
  health(): { servers: number; healthy: number } {
    let servers = 0;
    let healthy = 0;
    for (const config of this.store.load()) {
      servers += 1;
      if (this.live.has(config.id)) healthy += 1;
    }
    return { servers, healthy };
  }

  /** Closes every live client (process shutdown). */
  async closeAll(): Promise<void> {
    for (const serverId of [...this.live.keys()]) {
      await this.disconnect(serverId);
    }
  }
}

/**
 * A23-A-4：机密键匹配用词边界，避免误杀 MONKEY / KEYBOARD_LAYOUT / AUTHOR_NAME / XAUTHORITY 等
 * 仅「包含」敏感子串的正常变量。匹配形如 API_KEY / TOKEN / xxx_SECRET / PASSWORD / AUTH_TOKEN：
 * 敏感词须为整个键、或以 _ 分隔的独立段。
 */
const SECRET_KEY_RE = /(^|[_-])(key|token|secret|password|auth|credential)([_-]|$)/i;

/** Strips secrets from the inherited environment before spawning a child. */
function scrubEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (SECRET_KEY_RE.test(key)) continue;
    out[key] = value;
  }
  // Keep PATH and platform essentials so `npx` resolves.
  for (const key of ['PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP']) {
    if (env[key] !== undefined) out[key] = env[key];
  }
  return out;
}
