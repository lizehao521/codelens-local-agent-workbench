import { describe, expect, it } from 'vitest';
import { sendSSEEvent } from '../src/utils/sse.js';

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
    sendSSEEvent(res, 'x', undefined);
    expect(output()).not.toContain('data: undefined');
  });

  it('emits only JSON-parseable data segments for an undefined payload', () => {
    const { res, output } = makeResponse();
    sendSSEEvent(res, 'optional-fields', undefined);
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
    sendSSEEvent(res, 'missing-fields', undefined);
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
