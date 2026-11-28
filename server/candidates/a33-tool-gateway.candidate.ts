import { describe, expect, it } from 'vitest';
import { assessRisk, exemptCategory } from '../src/services/tools/security-gateway.js';
import type { ToolDefinition } from '../src/types/tool.js';

const httpDef = {
  name: 'http.request', source: 'builtin', risk: 'medium', approvalMode: 'soft',
} as unknown as ToolDefinition;
const ctx = { sandboxRoot: '/tmp' };

describe('A-3.3 工具网关/注册表判据', () => {
  // ===== A33-A-1：HTTP 未知/危险方法不得标为 low/none（fail-closed 风险分级）=====
  it('A33-A-1: TRACE/CONNECT/未知方法按高危处理，不给 low/none', () => {
    for (const method of ['TRACE', 'CONNECT', 'FOO', 'PROPFIND']) {
      const v = assessRisk(httpDef, { method }, ctx);
      expect(v.approvalMode, `${method} 不应免审批`).not.toBe('none');
      expect(v.risk).toBe('high');
    }
  });

  it('A33-A-1b: 非字符串 method 不得被当作低危免审批', () => {
    for (const method of [123, {}, null]) {
      const v = assessRisk(httpDef, { method }, ctx);
      expect(v.approvalMode, `method=${JSON.stringify(method)} 不应免审批`).not.toBe('none');
    }
  });

  // ===== 回归保护：安全方法仍 low/none，写方法仍 high/hard =====
  it('回归: GET/HEAD 仍 low/none', () => {
    for (const method of ['GET', 'HEAD']) {
      const v = assessRisk(httpDef, { method }, ctx);
      expect(v.risk).toBe('low');
      expect(v.approvalMode).toBe('none');
    }
  });

  it('回归: POST/PUT/PATCH/DELETE 仍 high/hard 且可豁免', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const v = assessRisk(httpDef, { method }, ctx);
      expect(v.risk).toBe('high');
      expect(v.approvalMode).toBe('hard');
      expect(exemptCategory('http.request', { method })).toBe('httpWrite');
    }
  });

  it('回归: sys.exec 永不可豁免', () => {
    expect(exemptCategory('sys.exec', { command: 'node' })).toBeNull();
  });
});
