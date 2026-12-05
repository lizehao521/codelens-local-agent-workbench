// #9 像素基线：为静态 UI 块建立视觉回归哨兵。
// 选「任务输入区」——初始新会话下 placeholder、禁用发送按钮、快捷键提示均确定，
// 不含上游 Key / 动态数据 / 实时状态，跨次运行像素稳定。
// 基线按 platform 隔离（见 playwright.config.ts snapshotPathTemplate），避免 OS 字体差异误报。
import { expect, test } from '@playwright/test';

test('任务输入区像素基线（静态、无上游依赖）', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('任务输入');
  await expect(input).toBeVisible();
  // 空输入态：placeholder + 禁用发送按钮 + Tab/→ 提示，均为静态渲染
  await expect(input).toHaveValue('');
  await expect(input.locator('..')).toHaveScreenshot('task-input-empty.png');
});
