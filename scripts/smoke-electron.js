/*
 * Electron 端到端冒烟测试：在真实 Chromium 渲染进程中加载页面，
 * 模拟点击与键盘事件，验证 DOM、CSP、脚本加载和交互都正常。
 *
 * 运行：npm run test:smoke
 * 可选：设置 CALC_CAPTURE=路径 保存一张界面截图用于人工检查。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const INDEX_HTML = path.join(__dirname, '..', 'src', 'renderer', 'index.html');
const CAPTURE_PATH = process.env.CALC_CAPTURE || '';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const PAGE_SCRIPT = `
(async () => {
  const display = document.getElementById('display');
  const expression = document.getElementById('expression');
  const text = () => display.textContent;
  const expr = () => expression.textContent.trim();
  const key = (k, code) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: code || '', bubbles: true, cancelable: true }));
  const click = (dataKey) => document.querySelector('[data-key="' + dataKey + '"]').click();
  const results = {};
  const check = (name, actual, expected) => { results[name] = { actual, expected, ok: actual === expected }; };

  check('initial', text(), '0');
  check('no-node-api', typeof window.require, 'undefined');
  check('no-process', typeof window.process, 'undefined');

  // 键盘：12 + 3 = 15
  key('1', 'Digit1'); key('2', 'Digit2'); key('+', 'BracketRight'); key('3', 'Digit3');
  check('typing-expression', expr(), '12 + 3');
  key('Enter', 'Enter');
  check('keyboard-add', text(), '15');
  check('keyboard-add-expr', expr(), '12 + 3 =');

  // 键盘：× 2 = 30（等号后继续运算）
  key('*', 'Digit8'); key('2', 'Digit2'); key('=', 'Equal');
  check('continue-after-equals', text(), '30');

  // 鼠标点击：C → 7 → × → 8 → =
  click('clear'); click('digit-7'); click('op-×'); click('digit-8'); click('equals');
  check('mouse-multiply', text(), '56');
  check('mouse-multiply-expr', expr(), '7 × 8 =');

  // 小数点 + 精确小数：0.1 + 0.2 = 0.3（键盘）
  key('Escape', 'Escape');
  key('.', 'Period'); key('1', 'Digit1'); key('+', 'NumpadAdd'); key('0', 'Digit0'); key('.', 'Period'); key('2', 'Digit2'); key('Enter', 'NumpadEnter');
  check('decimal-exact', text(), '0.3');

  // 除零错误 + 输入数字自动恢复
  click('clear'); click('digit-5'); click('op-÷'); click('digit-0'); click('equals');
  check('div-zero', text(), '除数不能为零');
  check('div-zero-error-class', display.classList.contains('is-error'), true);
  key('7', 'Digit7');
  check('recover-after-error', text(), '7');
  check('recover-clears-error-class', display.classList.contains('is-error'), false);

  // 键盘按下时对应按钮有视觉反馈
  key('Escape', 'Escape');
  key('9', 'Numpad9');
  check('pressed-feedback', document.querySelector('[data-key="digit-9"]').classList.contains('is-pressed'), true);
  check('numpad-digit', text(), '9');

  // 长数字自动缩小字号档位
  key('Escape', 'Escape');
  for (let i = 0; i < 15; i += 1) key('9', 'Digit9');
  check('max-input', text(), '999999999999999');
  check('long-number-shrinks', display.dataset.size, 'xs');
  await new Promise((r) => setTimeout(r, 150));
  check('pressed-feedback-cleared', document.querySelector('[data-key="digit-9"]').classList.contains('is-pressed'), false);

  return results;
})()
`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 320,
    height: 480,
    useContentSize: true,
    resizable: false,
    show: false,
    backgroundColor: '#eef1f6',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const consoleErrors = [];
  win.webContents.on('console-message', (event) => {
    // Electron 45 传入单个事件对象：{ level: 'info' | 'warning' | 'error' | 'debug', message, ... }
    const isProblem = event.level === 'error' || event.level === 'warning';
    if (isProblem) consoleErrors.push(String(event.message));
  });
  win.webContents.on('preload-error', (_event, _path, error) => {
    consoleErrors.push(String(error));
  });

  await win.loadFile(INDEX_HTML);
  const results = await win.webContents.executeJavaScript(PAGE_SCRIPT);

  if (CAPTURE_PATH) {
    // 截图前回到一个能展示算式与结果的典型状态：12 + 3 =
    await win.webContents.executeJavaScript(`
      (() => {
        const click = (k) => document.querySelector('[data-key="' + k + '"]').click();
        click('clear'); click('digit-1'); click('digit-2'); click('op-+'); click('digit-3'); click('equals');
      })()
    `);
    await sleep(300);
    const image = await win.webContents.capturePage();
    fs.mkdirSync(path.dirname(CAPTURE_PATH), { recursive: true });
    fs.writeFileSync(CAPTURE_PATH, image.toPNG());
    console.log('截图已保存:', CAPTURE_PATH);
  }

  const failures = Object.entries(results).filter(([, r]) => !r.ok);
  for (const [name, r] of Object.entries(results)) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${name}: actual=${JSON.stringify(r.actual)} expected=${JSON.stringify(r.expected)}`);
  }
  if (consoleErrors.length) {
    console.error('渲染进程控制台错误:', consoleErrors);
  }

  if (failures.length || consoleErrors.length) {
    console.error(`冒烟测试失败：${failures.length} 项断言失败，${consoleErrors.length} 条控制台错误`);
    app.exit(1);
  } else {
    console.log(`SMOKE_OK (${Object.keys(results).length} checks)`);
    app.exit(0);
  }
}).catch((error) => {
  console.error('冒烟测试异常:', error);
  app.exit(1);
});
