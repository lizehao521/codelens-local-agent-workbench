import { expect, test } from '@playwright/test';

/**
 * 首页初始态视觉回归基线（试点，单页面）。
 *
 * 只锁定「/」首页首屏的像素快照，不做弹窗/交互、不做全量基线、不接 CI。
 * 同机基准使用 maxDiffPixels=0；跨机渲染差异不在本轮解决范围（详见
 * docs/agent/VISUAL-BASELINE-2026-12-05.md）。
 */

test.use({ viewport: { width: 1440, height: 900 } });

test('首页初始态像素基线', async ({ page }) => {
  // 视觉基线默认不启用：仅当显式设 CODELENS_VISUAL_PIXEL=1 时运行。
  // 主 e2e（ui.spec.ts / policy-versions.spec.ts）默认不受影响，此门控只作用于本文件。
  test.skip(!process.env.CODELENS_VISUAL_PIXEL, '视觉基线未启用：设 CODELENS_VISUAL_PIXEL=1 运行');

  // 统一降低动效偏好，避免入场动画造成首帧抖动
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  // 注入禁用动画/过渡/光标闪烁样式，进一步稳定首帧
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        caret-color: transparent !important;
      }
    `,
  });

  // 等字体加载就绪，避免 FOIT/FOUT 引起的文本像素漂移
  await page.evaluate(() => document.fonts.ready);

  await expect(page).toHaveScreenshot('home-initial.png', {
    maxDiffPixels: 0,
    animations: 'disabled',
    caret: 'hide',
  });
});