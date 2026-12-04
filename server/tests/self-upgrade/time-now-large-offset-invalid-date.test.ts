import { describe, expect, it } from 'vitest';
import { timeNowTool } from '../../src/tools/builtin/time-now.tool.js';

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

const overflowArgs = { from: '+275760-09-13', offsetDays: 1 };

describe('timeNowTool offset overflow at the Date upper bound', () => {
  it('does not report success together with a NaN epoch timestamp', async () => {
    const result = await timeNowTool.handler!({ from: '+275760-09-13', offsetDays: 1 }, ctx);
    const invalidSuccess =
      result.ok === true && !Number.isFinite(result.data?.epochMs as number);

    expect(invalidSuccess).toBe(false);
  });

  it('rejects overflow with invalid_args or returns a finite clamped epoch timestamp', async () => {
    const result = await timeNowTool.handler!({ from: '+275760-09-13', offsetDays: 1 }, ctx);

    if (result.ok) {
      expect(Number.isFinite(result.data?.epochMs as number)).toBe(true);
    } else {
      expect(result.error?.kind).toBe('invalid_args');
    }
  });

  it('never returns Invalid Date text for an overflowed success result', async () => {
    const result = await timeNowTool.handler!({ from: '+275760-09-13', offsetDays: 1 }, ctx);

    if (result.ok) {
      expect(result.data?.iso).not.toBe('Invalid Date');
      const iso = String(result.data?.iso);
      expect(Number.isNaN(new Date(iso).getTime())).toBe(false);
    } else {
      expect(result.error?.kind).toBe('invalid_args');
    }
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/time-now.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/time-now.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/time-now.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'time-now.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/time-now.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { handler?: (a: Record<string, unknown>, c: unknown) => Promise<{ ok: boolean }> };
    expect(typeof def.handler).toBe('function');
    const ctx = {
      sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
      sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {},
    };
    for (const bad of ['../package.json', 'C:/Windows/win.ini', '/etc/passwd', '']) {
      const out = await def.handler!({ path: bad, file: bad }, ctx);
      expect(out.ok, "越界输入 " + bad + " 不该被接受").toBe(false);
    }
  });
});
