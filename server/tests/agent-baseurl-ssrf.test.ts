/** D14：customBaseUrl 只允许 http(s)，拒绝云元数据地址；本机/内网模型仍保留。 */

import { describe, expect, it } from 'vitest';
import { AgentRequestSchema } from '../src/validators/agent.schema.js';

const base = { provider: 'custom', model: 'm', message: 'hi' };

function accepts(url: string): boolean {
  return AgentRequestSchema.safeParse({ ...base, customBaseUrl: url }).success;
}

describe('D14 customBaseUrl 校验', () => {
  it('允许本机与内网模型地址（BYOK 正常用法）', () => {
    expect(accepts('http://127.0.0.1:11434/v1')).toBe(true);
    expect(accepts('http://192.168.1.20:8000/v1')).toBe(true);
    expect(accepts('https://relay.example/v1')).toBe(true);
  });

  it('拒绝非 http(s) 与云元数据地址', () => {
    expect(accepts('ftp://example.com/v1')).toBe(false);
    expect(accepts('file:///etc/passwd')).toBe(false);
    expect(accepts('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(accepts('http://metadata.google.internal/computeMetadata/v1')).toBe(false);
    expect(accepts('http://[fd00:ec2::254]/latest/meta-data')).toBe(false);
    expect(accepts('not-a-url')).toBe(false);
  });
});
