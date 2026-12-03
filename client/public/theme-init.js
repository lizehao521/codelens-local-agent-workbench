// 防主题闪烁：在 CSS 生效前读取 localStorage 设置并给 <html> 设 data-theme。
// 必须与 src/stores/settingsStore.ts 的 resolveTheme 保持一致；默认深色。
// 独立外部脚本（而非内联）以符合 CSP `script-src 'self'`。
(function () {
  try {
    var raw = localStorage.getItem('codeagent.settings.v1');
    var theme = raw ? JSON.parse(raw).theme || 'system' : 'system';
    var resolved =
      theme === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : theme;
    document.documentElement.setAttribute('data-theme', resolved);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
