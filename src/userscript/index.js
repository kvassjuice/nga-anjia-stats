import { mountAnjiaStats } from './app.js';

function boot() {
  try {
    if (window.top !== window.self) return;
    if (document.getElementById('nga-anjia-stats-host')) return;
    const api = mountAnjiaStats();
    window.__NGA_ANJIA_STATS__ = api;
    if (typeof GM_registerMenuCommand === 'function') {
      try {
        GM_registerMenuCommand('打开 NGA 安价统计面板', () => api.open());
      } catch { /* 某些脚本管理器不支持菜单命令 */ }
    }
  } catch (error) {
    // 初始化失败时输出到控制台，避免影响 NGA 页面本身
    console.error('[NGA 安价统计] 初始化失败：', error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
