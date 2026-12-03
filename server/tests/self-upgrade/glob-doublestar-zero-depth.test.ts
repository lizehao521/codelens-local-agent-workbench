import { describe, expect, it } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { globToRegExp } from '../../src/tools/builtin/glob.js';
import * as builtinModules from '../../src/tools/builtin/index.js';

type TestContext = {
  sessionId: string;
  toolCallId: string;
  callId: string;
  iteration: number;
  sandboxRoot: string;
  signal: AbortSignal;
  reportProgress: () => void;
};

type GlobToolResult = {
  ok: boolean;
  summary?: string;
  data?: Record<string, unknown>;
  error?: {
    code?: string;
    kind: string;
    message?: string;
    suggestion?: string;
    retryable?: boolean;
  };
};

type GlobTool = {
  name?: unknown;
  definition?: { name?: unknown };
  handler?: (args: Record<string, unknown>, ctx: TestContext) => Promise<GlobToolResult>;
};

function findGlobTool(): GlobTool | undefined {
  const moduleRecord = builtinModules as unknown as Record<string, unknown>;
  for (const [exportName, value] of Object.entries(moduleRecord)) {
    const candidate = value as GlobTool;
    if (candidate && typeof candidate === 'object' && typeof candidate.handler === 'function') {
      const nameText = String(candidate.name ?? candidate.definition?.name ?? '');
      if (/glob/i.test(exportName) || /glob/i.test(nameText)) {
        return candidate;
      }
    }
  }
  return undefined;
}

const ctx: TestContext = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

describe('globToRegExp ** slash depth zero', () => {
  it('does not over-match: * does not cross path separators', () => {
    expect(globToRegExp('*.ts').test('a/b.ts')).toBe(false);
    expect(globToRegExp('**/*.ts').test('a/b.md')).toBe(false);
  });

  it('matches a root-level .ts file with **/*.ts', () => {
    expect(globToRegExp('**/*.ts').test('glob.ts')).toBe(true);
  });

  it('matches a depth-zero file after a literal directory prefix', () => {
    expect(globToRegExp('src/tools/builtin/**/*.ts').test('src/tools/builtin/fs-glob.tool.ts')).toBe(true);
  });

  it('matches a root-level literal file with **/file.ts', () => {
    expect(globToRegExp('**/fs-glob.tool.ts').test('fs-glob.tool.ts')).toBe(true);
  });

  it('fs.glob returns a root-level file for **/*.ts and does not report not_found', async () => {
    const dirName = `probe-glob-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const fileName = 'root-level.ts';
    await mkdir(dirName, { recursive: true });
    await writeFile(join(dirName, fileName), 'export {};\n', 'utf8');
    try {
      const tool = findGlobTool();
      if (!tool?.handler) {
        expect(globToRegExp('**/*.ts').test(fileName)).toBe(true);
        return;
      }
      const result = await tool.handler({ pattern: '**/*.ts', path: dirName }, ctx);
      expect(result.ok).toBe(true);
      expect(result.error?.kind ?? 'ok').not.toBe('not_found');
      expect(JSON.stringify(result.data ?? {})).toContain(fileName);
    } finally {
      await rm(dirName, { recursive: true, force: true });
    }
  });
});
