import { webSearchTool } from '../src/tools/builtin/web-search.tool.js';

export async function runProbe(): Promise<void> {
  const ctx = {
    sessionId: 's',
    toolCallId: 't',
    callId: 'c',
    iteration: 1,
    sandboxRoot: process.cwd(),
    signal: new AbortController().signal,
    reportProgress: () => {},
  };

  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    url: 'https://www.bing.com/search?format=rss&q=cdata+probe',
    text: async () =>
      `<?xml version="1.0" encoding="utf-8"?><rss><channel><item><title>CDATA probe title</title><link>https://example.com/probe</link><description><![CDATA[probe summary text]]></description></item></channel></rss>`,
    json: async () => ({}),
    headers: { get: () => 'application/rss+xml' },
  });

  try {
    const r = await webSearchTool.handler!({ query: 'cdata probe', limit: 1 }, ctx);
    const kind = r.error?.kind ?? 'ok';
    const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);

    console.log(
      'PROBE_RESULT=' +
        JSON.stringify({
          reachedBehavior: !premature,
          kind,
          ok: r.ok,
          message: String(r.error?.message ?? '').slice(0, 160),
        }),
    );

    if (premature) process.exit(2);
  } finally {
    (globalThis as any).fetch = originalFetch;
  }
}

runProbe();
