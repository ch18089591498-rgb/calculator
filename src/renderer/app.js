/*
 * 渲染进程入口：把 DOM 事件（鼠标点击、键盘）接到核心状态机，并刷新显示。
 */
(function () {
  'use strict';

  const { Calculator } = window.CalculatorCore;
  const { mapKey } = window.CalculatorKeymap;

  const calc = new Calculator();
  const displayEl = document.getElementById('display');
  const expressionEl = document.getElementById('expression');
  const keysEl = document.getElementById('keys');
  const pressTimers = new Map();
  const IDLE_EXPRESSION = '\u00a0';

  /** 计算按键在 DOM 中的 data-key 标识（用于键盘按下时的视觉反馈）。 */
  function actionKey(action) {
    switch (action.type) {
      case 'digit':
        return 'digit-' + action.value;
      case 'decimal':
        return 'decimal';
      case 'operator':
        return 'op-' + action.value;
      case 'equals':
      case 'clear':
      case 'backspace':
      case 'sign':
        return action.type;
      default:
        return '';
    }
  }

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

  function render() {
    const text = calc.display;
    displayEl.textContent = text;
    displayEl.dataset.size = sizeFor(text, calc.isError);
    displayEl.classList.toggle('is-error', calc.isError);
    expressionEl.textContent = calc.expression || IDLE_EXPRESSION;
  }

  function flash(key) {
    const button = keysEl.querySelector('[data-key="' + key + '"]');
    if (!button) return;
    const previousTimer = pressTimers.get(button);
    if (previousTimer) clearTimeout(previousTimer);
    button.classList.add('is-pressed');
    const timer = setTimeout(() => {
      button.classList.remove('is-pressed');
      pressTimers.delete(button);
    }, 110);
    pressTimers.set(button, timer);
  }

  function perform(action) {
    switch (action.type) {
      case 'digit':
        calc.inputDigit(action.value);
        break;
      case 'decimal':
        calc.inputDecimal();
        break;
      case 'operator':
        calc.setOperator(action.value);
        break;
      case 'equals':
        calc.equals();
        break;
      case 'clear':
        calc.clear();
        break;
      case 'backspace':
        calc.backspace();
        break;
      case 'sign':
        calc.toggleSign();
        break;
      default:
        return;
    }
    render();

    const key = actionKey(action);
    if (key) flash(key);
  }

  keysEl.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    perform({ type: button.dataset.action, value: button.dataset.value });
    // 不让焦点留在按钮上，否则之后按空格或回车会再次触发该按钮。
    button.blur();
  });

  window.addEventListener('keydown', (event) => {
    const action = mapKey(event);
    if (!action) return;
    event.preventDefault();
    perform(action);
  });

  render();
})();
