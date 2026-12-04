/**
 * D3/D15：主题初始化不能是内联脚本（CSP `script-src 'self'` 会拦截），
 * 否则深色偏好用户会先看到白屏（FOUC），且该脚本永远不执行。
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(here, '..', '..', 'client');
const indexHtml = readFileSync(path.join(clientRoot, 'index.html'), 'utf8');
const themeInit = readFileSync(path.join(clientRoot, 'public', 'theme-init.js'), 'utf8');
const appSource = readFileSync(path.resolve(here, '..', 'src', 'app.ts'), 'utf8');

describe('D3/D15 CSP 与主题引导', () => {
  it('index.html 不再包含内联脚本，改为同源外部脚本', () => {
    // 匹配没有 src 属性的 <script>（内联）。
    expect(indexHtml).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(indexHtml).toContain('src="/theme-init.js"');
  });

  it('外部脚本仍然在 CSS 前设置 data-theme', () => {
    expect(themeInit).toContain("setAttribute('data-theme'");
    expect(themeInit).toContain('codeagent.settings.v1');
  });

  it('CSP script-src 允许同源脚本', () => {
    expect(appSource).toContain("'script-src'");
    // E6：未引用的 CDN 不得留在白名单（供应链攻击面收窄）
    expect(appSource).not.toContain('cdn.tailwindcss.com');
    expect(appSource).not.toContain('unpkg.com');
    expect(appSource).toContain("'self'");
  });
});
