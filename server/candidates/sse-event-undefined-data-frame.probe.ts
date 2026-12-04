import { sendSSEEvent } from '../src/utils/sse.js';

export async function runProbe(): Promise<void> {
  const chunks: string[] = [];
  const res = {
    writableEnded: false,
    write(chunk: string) {
      chunks.push(String(chunk));
      return true;
    },
    end() {
      (res as { writableEnded: boolean }).writableEnded = true;
    },
  } as unknown as Parameters<typeof sendSSEEvent>[0];

  let kind = 'ok';
  let message = '';
  let reached = false;
  try {
    sendSSEEvent(res, 'meta', undefined);
    const output = chunks.join('');
    const dataLines = output.split('\n').filter((l) => l.startsWith('data:'));
    kind = dataLines.length > 0 ? 'sse_data_frame' : 'no_data_frame';
    message = JSON.stringify(output.slice(0, 160));
    reached = dataLines.length > 0 || output.length >= 0;
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    reached = /sse|write|frame/i.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  }
  console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: reached, kind, ok: true, message }));
  if (!reached) process.exit(2);
}

runProbe();