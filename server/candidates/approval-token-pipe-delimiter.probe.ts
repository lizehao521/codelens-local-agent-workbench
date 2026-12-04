import { issueApprovalToken, setApprovalSecret, verifyApprovalToken } from '../src/utils/hmac.js';

export async function runProbe(): Promise<void> {
  setApprovalSecret('probe-secret-approval-token-pipe');
  const payload = {
    sessionId: 'session-probe',
    toolCallId: 'call|probe|pipes',
    toolName: 'tool|probe|pipes',
    argsDigestValue: 'args-digest-probe',
    expiresAt: Date.now() + 60_000,
  };
  let ok = false;
  let kind = 'ok';
  let message = '';
  let reached = false;
  try {
    const issued = issueApprovalToken(payload);
    const { expiresAt, ...expected } = payload;
    const r = verifyApprovalToken(issued.token, expected) as { ok: boolean; reason?: string };
    ok = r.ok === true;
    reached = true;
    kind = r.ok ? 'ok' : String(r.reason ?? 'unknown');
    message = r.ok ? 'pipe-containing binding fields round-trip' : String(r.reason);
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    message = msg.slice(0, 160);
    reached = /hmac|approval|token/i.test(msg);
    kind = reached ? 'runtime_error' : 'internal';
  }
  console.log('PROBE_RESULT=' + JSON.stringify({ reachedBehavior: reached, kind, ok, message }));
  if (!reached) process.exit(2);
}

runProbe();