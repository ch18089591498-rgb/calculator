/*
 * 渲染进程入口：把 DOM 事件（点击、键盘、右键菜单）接到核心状态机，
 * 并负责显示刷新、历史记录、格式设置、主题与窗口置顶的持久化。
 */
(function () {
  'use strict';

  const { Calculator, fromJSONRational, DEFAULT_FORMAT_OPTIONS, ROUNDING_MODES } = window.CalculatorCore;
  const { mapKey } = window.CalculatorKeymap;

  const SETTINGS_KEY = 'calc.settings.v1';
  const HISTORY_KEY = 'calc.history.v1';
  const SNAPSHOT_KEY = 'calc.snapshot.v1';
  const MAX_HISTORY = 50;
  const THEMES = ['light', 'dark', 'system'];
  const THEME_LABELS = { light: '浅色', dark: '深色', system: '跟随系统' };
  const NEXT_THEME = { light: 'dark', dark: 'system', system: 'light' };
  const MEMORY_KEYS = { clear: 'mem-clear', recall: 'mem-recall', add: 'mem-add', subtract: 'mem-sub', store: 'mem-store' };
  const IDLE_EXPRESSION = '\u00a0';
  const TOAST_DURATION = 1600;
  const FLASH_DURATION = 110;
  const MENU_MARGIN = 6;

  // ---------------------------------------------------------------------------
  // DOM 引用
  // ---------------------------------------------------------------------------

  const displayEl = document.getElementById('display');
  const expressionEl = document.getElementById('expression');
  const memoryIndicatorEl = document.getElementById('memory-indicator');
  const historyPanelEl = document.getElementById('history-panel');
  const historyToggleEl = document.getElementById('history-toggle');
  const historyListEl = document.getElementById('history-list');
  const historyEmptyEl = document.getElementById('history-empty');
  const settingsPanelEl = document.getElementById('settings-panel');
  const settingsToggleEl = document.getElementById('settings-toggle');
  const settingThemeEl = document.getElementById('setting-theme');
  const settingGroupingEl = document.getElementById('setting-grouping');
  const settingDecimalsEl = document.getElementById('setting-decimals');
  const settingRoundingEl = document.getElementById('setting-rounding');
  const pinToggleEl = document.getElementById('pin-toggle');
  const themeToggleEl = document.getElementById('theme-toggle');
  const contextMenuEl = document.getElementById('context-menu');
  const toastEl = document.getElementById('toast');

  // ---------------------------------------------------------------------------
  // 持久化读写（全部 try/catch，存储不可用时退回默认值）
  // ---------------------------------------------------------------------------

  function readJSON(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch (_err) {
      return null;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_err) {
      /* 存储不可用时忽略 */
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function loadSettings() {
    const raw = readJSON(SETTINGS_KEY);
    const source = isPlainObject(raw) ? raw : {};
    const formatRaw = isPlainObject(source.format) ? source.format : {};
    const format = { ...DEFAULT_FORMAT_OPTIONS };
    if (typeof formatRaw.useGrouping === 'boolean') format.useGrouping = formatRaw.useGrouping;
    if (formatRaw.decimals === null || formatRaw.decimals === 'auto') {
      format.decimals = null;
    } else if (
      typeof formatRaw.decimals === 'number' &&
      Number.isInteger(formatRaw.decimals) &&
      formatRaw.decimals >= 0 &&
      formatRaw.decimals <= 12
    ) {
      format.decimals = formatRaw.decimals;
    }
    if (ROUNDING_MODES.includes(formatRaw.rounding)) format.rounding = formatRaw.rounding;
    return {
      theme: THEMES.includes(source.theme) ? source.theme : 'light',
      alwaysOnTop: typeof source.alwaysOnTop === 'boolean' ? source.alwaysOnTop : false,
      format,
    };
  }

  function saveSettings() {
    writeJSON(SETTINGS_KEY, {
      theme: settings.theme,
      alwaysOnTop: settings.alwaysOnTop,
      format: { ...settings.format },
    });
  }

  function loadHistory() {
    const raw = readJSON(HISTORY_KEY);
    if (!Array.isArray(raw)) return [];
    const list = [];
    for (const item of raw) {
      if (list.length >= MAX_HISTORY) break;
      if (!isPlainObject(item)) continue;
      if (typeof item.expression !== 'string' || typeof item.result !== 'string') continue;
      if (fromJSONRational(item.value) === null) continue;
      list.push({
        expression: item.expression,
        result: item.result,
        value: { n: item.value.n, d: item.value.d },
      });
    }
    return list;
  }

  function saveHistory() {
    writeJSON(HISTORY_KEY, history);
  }

  function loadSnapshot() {
    const raw = readJSON(SNAPSHOT_KEY);
    return isPlainObject(raw) ? raw : null;
  }

  function saveSnapshot() {
    writeJSON(SNAPSHOT_KEY, calc.snapshot());
  }

  // ---------------------------------------------------------------------------
  // 启动状态：读取设置 → 创建核心 → 应用格式 → 恢复快照 → 读取历史
  // ---------------------------------------------------------------------------

  const settings = loadSettings();
  const calc = new Calculator();
  calc.setFormatOptions(settings.format);

  const restoredSnapshot = (function () {
    const snapshot = loadSnapshot();
    if (!snapshot) return false;
    try {
      return calc.restore(snapshot) === true;
    } catch (_err) {
      return false;
    }
  })();
  // 快照里的 formatOptions 可能早于设置面板的修改，以已保存的 settings.format 为准。
  if (restoredSnapshot) calc.setFormatOptions(settings.format);

  const history = loadHistory();

  // ---------------------------------------------------------------------------
  // Bridge（延迟读取，便于测试注入 stub）与工具函数
  // ---------------------------------------------------------------------------

  function bridge() {
    return window.calculatorApp || null;
  }

  let toastTimer = null;

  function showToast(message) {
    toastEl.textContent = String(message);
    toastEl.hidden = false;
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, TOAST_DURATION);
  }

  const pressTimers = new Map();

  /** 根据文本长度选择字号档位，保证长数字不溢出显示区。 */
  function sizeFor(text, isError) {
    if (isError) return 'error';
    const length = text.length;
    if (length <= 8) return 'lg';
    if (length <= 10) return 'md';
    if (length <= 13) return 'sm';
    if (length <= 17) return 'xs';
    if (length <= 22) return 'xxs';
    if (length <= 27) return 'tiny';
    return 'micro';
  }

  /** 按键视觉反馈：在整页范围查找 data-key（记忆键在 #keys 之外）。 */
  function flash(dataKey) {
    if (!dataKey) return;
    const button = document.querySelector('[data-key="' + dataKey + '"]');
    if (!button) return;
    const previousTimer = pressTimers.get(button);
    if (previousTimer !== undefined) clearTimeout(previousTimer);
    button.classList.add('is-pressed');
    const timer = setTimeout(() => {
      button.classList.remove('is-pressed');
      pressTimers.delete(button);
    }, FLASH_DURATION);
    pressTimers.set(button, timer);
  }

  // ---------------------------------------------------------------------------
  // 主题、顶栏状态与 render
  // ---------------------------------------------------------------------------

  function applyTheme() {
    if (!THEMES.includes(settings.theme)) settings.theme = 'light';
    document.documentElement.dataset.theme = settings.theme;
    const title = '切换主题（当前：' + (THEME_LABELS[settings.theme] || THEME_LABELS.light) + '）';
    themeToggleEl.title = title;
    themeToggleEl.setAttribute('aria-label', title);
  }

  function syncHistoryToggle() {
    const open = !historyPanelEl.hidden;
    historyToggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    historyToggleEl.classList.toggle('is-active', open);
  }

  function syncSettingsToggle() {
    const open = !settingsPanelEl.hidden;
    settingsToggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    settingsToggleEl.classList.toggle('is-active', open);
  }

  function render() {
    const text = calc.display;
    displayEl.textContent = text;
    displayEl.dataset.size = sizeFor(text, calc.isError);
    displayEl.classList.toggle('is-error', calc.isError);
    expressionEl.textContent = calc.expression || IDLE_EXPRESSION;
    memoryIndicatorEl.hidden = !calc.hasMemory;

    const pinned = settings.alwaysOnTop === true;
    pinToggleEl.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    pinToggleEl.classList.toggle('is-active', pinned);
    pinToggleEl.title = pinned ? '取消窗口置顶' : '窗口置顶';

    syncHistoryToggle();
    syncSettingsToggle();
  }

  // ---------------------------------------------------------------------------
  // 历史记录
  // ---------------------------------------------------------------------------

  function renderHistory() {
    historyListEl.textContent = '';
    for (let i = 0; i < history.length; i += 1) {
      const record = history[i];
      const li = document.createElement('li');
      li.className = 'history-list__item';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-item';
      button.dataset.historyIndex = String(i);
      const exprSpan = document.createElement('span');
      exprSpan.className = 'history-item__expr';
      exprSpan.textContent = record.expression;
      const resultSpan = document.createElement('span');
      resultSpan.className = 'history-item__result';
      resultSpan.textContent = record.result;
      button.appendChild(exprSpan);
      button.appendChild(resultSpan);
      li.appendChild(button);
      historyListEl.appendChild(li);
    }
    historyEmptyEl.hidden = history.length > 0;
  }

  function pushHistory(record) {
    if (!isPlainObject(record)) return;
    if (typeof record.expression !== 'string' || typeof record.result !== 'string') return;
    if (fromJSONRational(record.value) === null) return;
    history.unshift({
      expression: record.expression,
      result: record.result,
      value: { n: record.value.n, d: record.value.d },
    });
    if (history.length > MAX_HISTORY) history.length = MAX_HISTORY;
  }

  /** equals / paste 之后：lastRecord 是本次新产生的记录才写入历史。 */
  function recordIfNew(before) {
    const record = calc.lastRecord;
    if (record && record !== before) {
      pushHistory(record);
      saveHistory();
      renderHistory();
    }
  }

  function openHistory() {
    settingsPanelEl.hidden = true;
    syncSettingsToggle();
    hideContextMenu();
    historyPanelEl.hidden = false;
    syncHistoryToggle();
    renderHistory();
  }

  function closeHistory() {
    historyPanelEl.hidden = true;
    syncHistoryToggle();
  }

  function toggleHistory() {
    if (historyPanelEl.hidden) openHistory();
    else closeHistory();
  }

  function clearHistory() {
    history.length = 0;
    saveHistory();
    renderHistory();
    showToast('历史已清空');
  }

  function loadHistoryEntry(indexText) {
    const index = Number(indexText);
    if (!Number.isInteger(index) || index < 0 || index >= history.length) return;
    const record = history[index];
    const value = fromJSONRational(record && record.value);
    if (value === null) {
      showToast('历史记录无效');
      return;
    }
    closeHistory();
    const ok = calc.loadValue(value);
    render();
    saveSnapshot();
    if (ok) showToast('已载入结果');
    else if (calc.isError) showToast(calc.display);
  }

  // ---------------------------------------------------------------------------
  // 设置面板
  // ---------------------------------------------------------------------------

  function syncSettingsControls() {
    settingThemeEl.value = settings.theme;
    settingGroupingEl.checked = settings.format.useGrouping === true;
    settingDecimalsEl.value = settings.format.decimals === null ? 'auto' : String(settings.format.decimals);
    settingRoundingEl.value = settings.format.rounding;
  }

  function applyFormatSettings() {
    settings.format = calc.setFormatOptions(settings.format);
    saveSettings();
    render();
  }

  function openSettings() {
    hideContextMenu();
    historyPanelEl.hidden = true;
    syncHistoryToggle();
    settingsPanelEl.hidden = false;
    syncSettingsToggle();
    syncSettingsControls();
  }

  function closeSettings() {
    settingsPanelEl.hidden = true;
    syncSettingsToggle();
  }

  function toggleSettings() {
    if (settingsPanelEl.hidden) openSettings();
    else closeSettings();
  }

  function resetSettings() {
    settings.format = { ...DEFAULT_FORMAT_OPTIONS };
    applyFormatSettings();
    syncSettingsControls();
    showToast('已恢复默认设置');
  }

  function cycleTheme() {
    const current = THEMES.includes(settings.theme) ? settings.theme : 'light';
    settings.theme = NEXT_THEME[current] || 'light';
    applyTheme();
    syncSettingsControls();
    saveSettings();
    showToast('主题：' + (THEME_LABELS[settings.theme] || ''));
  }

  // ---------------------------------------------------------------------------
  // 窗口置顶
  // ---------------------------------------------------------------------------

  async function setAlwaysOnTopState(next) {
    const b = bridge();
    if (!b || typeof b.setAlwaysOnTop !== 'function') {
      showToast('窗口置顶设置失败');
      return false;
    }
    let applied = next;
    try {
      const result = await b.setAlwaysOnTop(next);
      if (typeof result === 'boolean') applied = result;
    } catch (_err) {
      showToast('窗口置顶设置失败');
      return false;
    }
    settings.alwaysOnTop = applied;
    saveSettings();
    render();
    return true;
  }

  function togglePin() {
    setAlwaysOnTopState(!settings.alwaysOnTop);
  }

  // ---------------------------------------------------------------------------
  // 复制 / 粘贴
  // ---------------------------------------------------------------------------

  async function copyResult() {
    const text = calc.copyText;
    if (!text) {
      showToast('没有可复制的结果');
      return;
    }
    let ok = false;
    try {
      const b = bridge();
      if (b && typeof b.writeClipboard === 'function') {
        const result = await b.writeClipboard(text);
        ok = result !== false;
      } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (_err) {
      ok = false;
    }
    showToast(ok ? '已复制' : '复制失败');
  }

  async function pasteFromClipboard() {
    let text = '';
    let readOk = false;
    try {
      const b = bridge();
      if (b && typeof b.readClipboard === 'function') {
        const result = await b.readClipboard();
        text = typeof result === 'string' ? result : '';
        readOk = true;
      } else if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const result = await navigator.clipboard.readText();
        text = typeof result === 'string' ? result : '';
        readOk = true;
      }
    } catch (_err) {
      readOk = false;
    }
    if (!readOk) {
      showToast('无法读取剪贴板');
      return;
    }
    const before = calc.lastRecord;
    let ok = false;
    try {
      ok = calc.paste(text) === true;
    } catch (_err) {
      ok = false;
    }
    if (!ok) {
      showToast('无法识别剪贴板内容');
      return;
    }
    render();
    saveSnapshot();
    recordIfNew(before);
    if (calc.isError) showToast(calc.display);
    else showToast('已粘贴');
  }

  // ---------------------------------------------------------------------------
  // 右键菜单
  // ---------------------------------------------------------------------------

  function showContextMenu(x, y) {
    contextMenuEl.hidden = false;
    const rect = contextMenuEl.getBoundingClientRect();
    const maxLeft = window.innerWidth - rect.width - MENU_MARGIN;
    const maxTop = window.innerHeight - rect.height - MENU_MARGIN;
    let left = Number.isFinite(x) ? x : MENU_MARGIN;
    let top = Number.isFinite(y) ? y : MENU_MARGIN;
    left = Math.max(MENU_MARGIN, Math.min(left, maxLeft));
    top = Math.max(MENU_MARGIN, Math.min(top, maxTop));
    // 用 CSSOM 设置定位，避免内联 style 属性触发 CSP。
    contextMenuEl.style.left = Math.round(left) + 'px';
    contextMenuEl.style.top = Math.round(top) + 'px';
  }

  function hideContextMenu() {
    if (!contextMenuEl.hidden) contextMenuEl.hidden = true;
  }

  // ---------------------------------------------------------------------------
  // 动作分发
  // ---------------------------------------------------------------------------

  function commit(dataKey) {
    render();
    saveSnapshot();
    if (dataKey) flash(dataKey);
  }

  function doAction(action, value) {
    switch (action) {
      case 'digit':
        calc.inputDigit(value);
        commit('digit-' + value);
        break;
      case 'decimal':
        calc.inputDecimal();
        commit('decimal');
        break;
      case 'operator':
        calc.setOperator(value);
        commit('op-' + value);
        break;
      case 'equals': {
        const before = calc.lastRecord;
        calc.equals();
        render();
        saveSnapshot();
        recordIfNew(before);
        flash('equals');
        break;
      }
      case 'clear':
        calc.clear();
        commit('clear');
        break;
      case 'backspace':
        calc.backspace();
        commit('backspace');
        break;
      case 'sign':
        calc.toggleSign();
        commit('sign');
        break;
      case 'percent':
        calc.percent();
        commit('percent');
        break;
      case 'unary': {
        let dataKey = '';
        if (value === 'square') {
          calc.square();
          dataKey = 'unary-square';
        } else if (value === 'sqrt') {
          calc.squareRoot();
          dataKey = 'unary-sqrt';
        } else if (value === 'reciprocal') {
          calc.reciprocal();
          dataKey = 'unary-reciprocal';
        } else {
          return;
        }
        commit(dataKey);
        break;
      }
      case 'memory': {
        if (!Object.prototype.hasOwnProperty.call(MEMORY_KEYS, value)) return;
        if (value === 'clear') calc.memoryClear();
        else if (value === 'recall') calc.memoryRecall();
        else if (value === 'add') calc.memoryAdd();
        else if (value === 'subtract') calc.memorySubtract();
        else calc.memoryStore();
        commit(MEMORY_KEYS[value]);
        break;
      }
      case 'toggle-history':
        toggleHistory();
        break;
      case 'close-history':
        closeHistory();
        break;
      case 'clear-history':
        clearHistory();
        break;
      case 'toggle-settings':
        toggleSettings();
        break;
      case 'close-settings':
        closeSettings();
        break;
      case 'reset-settings':
        resetSettings();
        break;
      case 'toggle-pin':
        togglePin();
        break;
      case 'cycle-theme':
        cycleTheme();
        break;
      case 'copy':
        copyResult();
        break;
      case 'paste':
        pasteFromClipboard();
        break;
      default:
        break;
    }
  }

  function handleClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      hideContextMenu();
      return;
    }

    const menuItem = target.closest('#context-menu button[data-action]');
    if (menuItem) {
      hideContextMenu();
      doAction(menuItem.dataset.action, menuItem.dataset.value);
      menuItem.blur();
      return;
    }
    if (contextMenuEl.contains(target)) return;

    hideContextMenu();

    const historyButton = target.closest('#history-list [data-history-index]');
    if (historyButton) {
      loadHistoryEntry(historyButton.dataset.historyIndex);
      historyButton.blur();
      return;
    }

    const button = target.closest('button[data-action]');
    if (!button) return;
    doAction(button.dataset.action, button.dataset.value);
    button.blur();
  }

  // ---------------------------------------------------------------------------
  // 键盘
  // ---------------------------------------------------------------------------

  function isFormElement(el) {
    if (!el || typeof el.tagName !== 'string') return false;
    const tag = el.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  }

  function handleKeydown(event) {
    const key = typeof event.key === 'string' ? event.key : '';
    const lower = key.toLowerCase();

    // 1. Escape：按打开层级依次只关闭最上层
    if (key === 'Escape') {
      if (!contextMenuEl.hidden) {
        hideContextMenu();
        event.preventDefault();
        return;
      }
      if (!settingsPanelEl.hidden) {
        closeSettings();
        event.preventDefault();
        return;
      }
      if (!historyPanelEl.hidden) {
        closeHistory();
        event.preventDefault();
        return;
      }
      // 否则落到 mapKey → clear
    }

    // 2. Ctrl/Cmd 组合键
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (lower === 'c' && !event.shiftKey) {
        event.preventDefault();
        copyResult();
        return;
      }
      if (lower === 'v') {
        event.preventDefault();
        pasteFromClipboard();
        return;
      }
      return;
    }

    // 3. 表单控件聚焦或面板打开时不处理计算键
    if (isFormElement(document.activeElement) || isFormElement(event.target)) return;
    if (!settingsPanelEl.hidden || !historyPanelEl.hidden) return;

    // 4. 计算键
    const action = mapKey(event);
    if (!action) return;
    event.preventDefault();
    doAction(action.type, action.value);
  }

  // ---------------------------------------------------------------------------
  // 事件绑定与启动
  // ---------------------------------------------------------------------------

  settingThemeEl.addEventListener('change', () => {
    const value = settingThemeEl.value;
    settings.theme = THEMES.includes(value) ? value : 'light';
    applyTheme();
    saveSettings();
    syncSettingsControls();
    render();
  });

  settingGroupingEl.addEventListener('change', () => {
    settings.format.useGrouping = settingGroupingEl.checked === true;
    applyFormatSettings();
    syncSettingsControls();
  });

  settingDecimalsEl.addEventListener('change', () => {
    const raw = settingDecimalsEl.value;
    settings.format.decimals = raw === 'auto' ? null : Number(raw);
    applyFormatSettings();
    syncSettingsControls();
  });

  settingRoundingEl.addEventListener('change', () => {
    settings.format.rounding = settingRoundingEl.value;
    applyFormatSettings();
    syncSettingsControls();
  });

  document.addEventListener('click', handleClick);
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    showContextMenu(event.clientX, event.clientY);
  });
  window.addEventListener('blur', hideContextMenu);
  window.addEventListener('resize', hideContextMenu);

  function requestStartupAlwaysOnTop() {
    try {
      const b = bridge();
      if (b && typeof b.setAlwaysOnTop === 'function') {
        Promise.resolve(b.setAlwaysOnTop(true)).catch(() => {});
      }
    } catch (_err) {
      /* 启动时的置顶失败忽略 */
    }
  }

  function initialize() {
    applyTheme();
    syncSettingsControls();
    syncHistoryToggle();
    syncSettingsToggle();
    if (settings.alwaysOnTop) requestStartupAlwaysOnTop();
    render();
    renderHistory();
  }

  initialize();
})();
