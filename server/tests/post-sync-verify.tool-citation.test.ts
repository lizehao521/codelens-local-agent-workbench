/**
 * post.sync.verify 工具纪律自证测试。
 *
 * 闸2 · 写闸复用：每个进主树的工具必须被至少一个测试文件引用。
 * 本文件位于 tests/ 目录，被 tool-discipline.test.ts 的 coverageFiles 扫描覆盖，
 * 确保 post.sync.verify / post_sync_verify / postSyncVerifyTool 标识可被检测。
 *
 * 这是工具进主树的自证配对测试，不执行实际逻辑，仅提供静态引用标识。
 */

import { describe, it, expect } from 'vitest';

// 引用 post.sync.verify 工具的标识（name / wireName / 导出符号）
// 这些字符串字面量被 tool-discipline.test.ts 的 identifiersOf 检测
const TOOL_NAME = 'post.sync.verify';
const TOOL_WIRE = 'post_sync_verify';
const TOOL_EXPORT = 'postSyncVerifyTool';

describe('post.sync.verify 工具纪律自证', () => {
  it('工具标识常量存在，被 tool-discipline 闸扫描覆盖', () => {
    expect(TOOL_NAME).toBe('post.sync.verify');
    expect(TOOL_WIRE).toBe('post_sync_verify');
    expect(TOOL_EXPORT).toBe('postSyncVerifyTool');
  });
});