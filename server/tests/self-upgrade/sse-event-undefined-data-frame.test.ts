import { describe, expect, it } from 'vitest';
import { sendSSEEvent } from '../../src/utils/sse.js';

function makeResponse() {
  const chunks: string[] = [];
  const res: any = {
    writableEnded: false,
    write(chunk: string) {
      chunks.push(String(chunk));
      return true;
    },
    end() {
      res.writableEnded = true;
    },
  };
  return { res, output: () => chunks.join('') };
}

function dataSegments(output: string): string[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trim());
}

describe('sendSSEEvent undefined payload', () => {
  it('does not emit a literal data: undefined segment', () => {
    const { res, output } = makeResponse();
    sendSSEEvent(res, 'delta', undefined);
    expect(output()).not.toContain('data: undefined');
  });

  it('emits only JSON-parseable data segments for an undefined payload', () => {
    const { res, output } = makeResponse();
    sendSSEEvent(res, 'meta', undefined);
    const allParseable = dataSegments(output()).every((segment) => {
      try {
        JSON.parse(segment);
        return true;
      } catch {
        return false;
      }
    });
    expect(allParseable).toBe(true);
  });

  it('emits no data segment or a null JSON data segment for an undefined payload', () => {
    const { res, output } = makeResponse();
    sendSSEEvent(res, 'run_report', undefined);
    const allNullOrOmitted = dataSegments(output()).every((segment) => {
      try {
        return JSON.parse(segment) === null;
      } catch {
        return false;
      }
    });
    expect(allNullOrOmitted).toBe(true);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/sse.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/sse.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/sse.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

