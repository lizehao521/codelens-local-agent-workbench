/** D17：创建与 PATCH 的标题校验口径一致（trim + 非空 + 同一长度上限）。 */

import { describe, expect, it } from 'vitest';
import { CreateSessionSchema, PatchSessionSchema } from '../src/validators/session.schema.js';

describe('D17 标题校验', () => {
  it('create 可省略标题，但显式空标题/空白标题被拒', () => {
    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm' }).success).toBe(true);
    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: '' }).success).toBe(false);
    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: '   ' }).success).toBe(false);
    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: '\n' }).success).toBe(false);
  });

  it('create 与 PATCH 都 trim，且长度上限一致（201 ASCII 拒、100 emoji 收）', () => {
    const trimmed = CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: '  hi  ' });
    expect(trimmed.success && trimmed.data.title).toBe('hi');

    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: 'a'.repeat(201) }).success).toBe(false);
    expect(PatchSessionSchema.safeParse({ title: 'a'.repeat(201) }).success).toBe(false);
    expect(CreateSessionSchema.safeParse({ provider: 'p', model: 'm', title: '😀'.repeat(100) }).success).toBe(true);
    expect(PatchSessionSchema.safeParse({ title: '   ' }).success).toBe(false);
  });
});
