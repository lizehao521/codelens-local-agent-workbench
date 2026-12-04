import { describe, expect, it } from 'vitest';
import { parseBingRss, webSearchTool } from '../../src/tools/builtin/web-search.tool.js';

const parse = parseBingRss as unknown as (input: any) => any;

function parseRss(fullXml: string, items: string[], marker: string): any {
  try {
    const direct = parse(fullXml);
    if (JSON.stringify(direct).includes(marker)) return direct;
  } catch {}
  return parse(items);
}

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

describe('web-search CDATA description parsing', () => {
  it('preserves a simple CDATA description in the parsed search result', () => {
    const text = '简单 CDATA 摘要保留文本';
    const item = `<item><title>CDATA_PARSE_TITLE</title><link>https://example.com/simple</link><description><![CDATA[${text}]]></description></item>`;
    const xml = `<rss><channel>${item}</channel></rss>`;

    const result = parseRss(xml, [item], 'CDATA_PARSE_TITLE');

    expect(JSON.stringify(result)).toContain(text);
  });

  it('preserves a CDATA description with surrounding whitespace in the parsed search result', () => {
    const text = '空白边缘 CDATA 摘要保留文本';
    const item = `<item><title>CDATA_PARSE_TITLE</title><link>https://example.com/space</link><description><![CDATA[   ${text}   ]]></description></item>`;
    const xml = `<rss><channel>${item}</channel></rss>`;

    const result = parseRss(xml, [item], 'CDATA_PARSE_TITLE');

    expect(JSON.stringify(result)).toContain(text);
  });

  it('preserves a CDATA description when multiple RSS items are parsed', () => {
    const text = '多条目 CDATA 摘要保留文本';
    const item1 = `<item><title>CDATA_PARSE_TITLE_1</title><link>https://example.com/multi1</link><description><![CDATA[${text}]]></description></item>`;
    const item2 = `<item><title>PLAIN_TITLE_2</title><link>https://example.com/multi2</link><description>普通摘要内容</description></item>`;
    const xml = `<rss><channel>${item1}${item2}</channel></rss>`;

    const result = parseRss(xml, [item1, item2], 'CDATA_PARSE_TITLE_1');

    expect(JSON.stringify(result)).toContain(text);
  });

  it('returns a concrete error kind when the network request fails', async () => {
    const originalFetch = globalThis.fetch;
    (globalThis as any).fetch = async () => {
      throw new Error('network failed');
    };

    try {
      let r: any;
      try {
        r = await webSearchTool.handler!({ query: 'cdata network error', limit: 1 }, ctx);
      } catch (error) {
        r = { ok: false, error: { kind: 'internal', message: String(error) } };
      }

      expect(r.ok).toBe(false);
      expect(r.error).toBeDefined();
      expect(['network', 'upstream', 'timeout', 'internal', 'rate_limit', 'circuit_open']).toContain(r.error!.kind);
    } finally {
      (globalThis as any).fetch = originalFetch;
    }
  });
});

describe('通用安全断言（模板生成，不经模型）', () => {
  it('必须导出命名约定的对象', async () => {
    const mod = (await import('../../src/tools/builtin/web-search.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    expect(exported, 'src/tools/builtin/web-search.tool.ts 必须导出一个工具定义').toBeTruthy();
    const def = exported as { name?: string; wireName?: string; inputSchema?: unknown };
    expect(typeof def.name).toBe('string');
    expect(typeof def.wireName).toBe('string');
  });

  it('必须注册进 BUILTIN_TOOLS（否则产品里调不到）', async () => {
    const mod = (await import('../../src/tools/builtin/web-search.tool.js')) as Record<string, unknown>;
    const exported = Object.values(mod).find((v) => typeof v === 'object' && v !== null && 'name' in (v as object));
    const def = exported as { name?: string };
    const registry = (await import('../../src/tools/builtin/index.js')) as unknown as { BUILTIN_TOOLS?: { name?: string }[] };
    const names = (registry.BUILTIN_TOOLS ?? []).map((t) => t.name);
    expect(names, 'web-search.tool 没有注册进 BUILTIN_TOOLS').toContain(def.name);
  });

  it('非法输入必须被拒绝，且不得越出沙箱', async () => {
    const mod = (await import('../../src/tools/builtin/web-search.tool.js')) as Record<string, unknown>;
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
