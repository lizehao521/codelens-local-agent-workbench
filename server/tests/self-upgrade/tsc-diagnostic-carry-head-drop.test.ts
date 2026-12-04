import { describe, expect, it } from 'vitest';
import { parseTscOutput } from '../../src/tools/builtin/type-check.tool.js';

type ParsedDiagnostics = {
  errors: Array<{ file?: string; line?: number; column?: number; code?: string; message?: string }>;
  total: number;
};

const parse = parseTscOutput as unknown as (output: string) => ParsedDiagnostics;
const overlongDiagnostic = `src/a.ts(1,1): error TS1005: ${'x'.repeat(9000)}`;

describe('parseTscOutput overlong single-line tsc diagnostic handling', () => {
  it('counts an over-8192-character single-line tsc diagnostic as one total', () => {
    const parsed = parse(overlongDiagnostic);
    expect(parsed.total).toBe(1);
  });

  it('keeps file and line from an over-8192-character single-line tsc diagnostic', () => {
    const parsed = parse(overlongDiagnostic);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0]?.file).toBe('src/a.ts');
    expect(parsed.errors[0]?.line).toBe(1);
  });

  it('does not under-report an overlong tsc error diagnostic as zero total or zero errors', () => {
    const parsed = parse(overlongDiagnostic);
    expect(parsed.total).not.toBe(0);
    expect(parsed.errors.length).not.toBe(0);
  });

  it('keeps the TS1005 diagnostic code for an overlong tsc error line', () => {
    const parsed = parse(overlongDiagnostic);
    expect(parsed.errors[0]?.code).toBe('TS1005');
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/type-check.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/type-check.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/type-check.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'type-check.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/type-check.tool.js')) as Record<string, unknown>;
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
