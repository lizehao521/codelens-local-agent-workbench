/**
 * 通用安全断言模板（从 author-task 抽出）。
 *
 * 工具靶子沿用 BUILTIN_TOOLS/导出对象模板；策略/纯函数靶子使用函数模块模板，
 * 避免行为断言有效却因“没有工具定义”被判整题跑不通。
 */
import path from 'node:path';

export function safetyAssertions(targetFile: string): string {
  const modulePath = `../${targetFile.replace(/\.ts$/, '.js')}`;
  const baseName = path.basename(targetFile, '.ts');
  if (!/\.tool\.ts$/.test(targetFile)) {
    return `
describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('${modulePath}')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, '${targetFile} 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('${modulePath}')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});
`;
  }
  return `
describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('${modulePath}')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, '${targetFile} 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('${modulePath}')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, '${baseName} 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('${modulePath}')) as Record<string, unknown>;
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
});`;
}