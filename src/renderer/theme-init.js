/*
 * 在 <head> 中、样式表之前同步应用已保存的主题，避免启动时浅色闪烁。
 * 只读取 localStorage['calc.settings.v1'].theme，不产生其他副作用。
 */
(function () {
  'use strict';

  try {
    var theme = 'light';
    var raw = localStorage.getItem('calc.settings.v1');
    if (raw) {
      var parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system')
      ) {
        theme = parsed.theme;
      }
    }
    document.documentElement.dataset.theme = theme;
  } catch (_err) {
    try {
      document.documentElement.dataset.theme = 'light';
    } catch (_ignored) {
      /* 忽略：HTML 默认已是 data-theme="light" */
    }
  }
})();
