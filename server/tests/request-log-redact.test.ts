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

  it('无查询串或无可脱敏参数时原样返回', () => {
    expect(redactUrl('/api/health')).toBe('/api/health');
    expect(redactUrl('/api/v1/runs?sessionId=abc&limit=20')).toBe('/api/v1/runs?sessionId=abc&limit=20');
  });
});
