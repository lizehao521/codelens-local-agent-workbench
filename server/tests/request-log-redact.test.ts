/** D23：请求日志不得把查询串里的密钥/恢复码明文落盘。 */

import { describe, expect, it } from 'vitest';
import { redactUrl } from '../src/middlewares/request-log.js';

describe('request log 脱敏', () => {
  it('敏感查询参数替换为 ***，其余保留', () => {
    const out = redactUrl('/api/v1/sessions/abc/export.md?token=secret&x=1&deviceToken=dt');
    expect(out).toContain('token=***');
    expect(out).toContain('deviceToken=***');
    expect(out).toContain('x=1');
    expect(out).not.toContain('secret');
    expect(out).not.toContain('dt');
  });

  it('C1：auth/credential/passwd/private_key 同样脱敏（清单先于参数出现）', () => {
    const out = redactUrl('/api/x?a=1&auth=t1&credential=t2&passwd=t3&private_key=t4');
    expect(out).toContain('auth=***');
    expect(out).toContain('credential=***');
    expect(out).toContain('passwd=***');
    expect(out).toContain('private_key=***');
    expect(out).not.toContain('t1');
    expect(out).not.toContain('t4');
    expect(out).toContain('a=1');
  });

  it('无查询串或无可脱敏参数时原样返回', () => {
    expect(redactUrl('/api/health')).toBe('/api/health');
    expect(redactUrl('/api/v1/runs?sessionId=abc&limit=20')).toBe('/api/v1/runs?sessionId=abc&limit=20');
  });
});
