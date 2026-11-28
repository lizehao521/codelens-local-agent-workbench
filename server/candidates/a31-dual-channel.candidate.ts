import { describe, expect, it } from 'vitest';
import { ChannelRouter } from '../src/services/agent/channel-router.service.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

describe('A-3.1 双通道层判据', () => {
  // ===== A-3：shouldDegrade 不得把运行时工具错误误判为「通道不支持」 =====
  it('A31-A-3: 不因工具结果/参数错误误降级 native→react', () => {
    const runtimeErrors = [
      'HTTP 400 invalid tool_use_id: tool result references unknown call',
      'HTTP 400 invalid function arguments for user lookup',
      'invalid tool configuration supplied by user',
      'function execution timeout after 30s',
    ];
    for (const msg of runtimeErrors) {
      expect(ChannelRouter.shouldDegrade(new Error(msg)), `${msg} 不应触发降级`).toBe(false);
    }
  });

  it('回归: 真正的 function calling 不支持仍触发降级', () => {
    const unsupported = [
      'HTTP 400: tools parameter not supported',
      'Function calling not supported by this model',
      'HTTP 422 unrecognized request argument: tools',
      'function calling is not enabled',
      'does not support function calling',
      'tool_calls are not supported by this endpoint',
    ];
    for (const msg of unsupported) {
      expect(ChannelRouter.shouldDegrade(new Error(msg)), `${msg} 应触发降级`).toBe(true);
    }
  });

  // ===== B-4：INVALID_JSON 警告文案不得承诺未执行的「回喂」 =====
  it('A31-B-4: INVALID_JSON 警告文案与实际行为一致', () => {
    const src = readFileSync(fileURLToPath(new URL('../src/services/agent/native-channel.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/已按失败回喂/);
  });
});
