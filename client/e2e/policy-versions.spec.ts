// X4：π 版本面板 e2e —— 侧栏「π 版本」可打开版本历史（C3 回滚溯源的观测面）。
import { test, expect } from '@playwright/test';

test('π 版本面板打开并展示版本历史', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'π 版本' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('π 版本历史');
  // 有版本链则渲染「来源」溯源行；空库渲染空态文案（两者必居其一）
  await expect(dialog).toContainText(/来源|还没有任何 π 版本/);
});
