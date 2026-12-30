/*
 * 键盘映射：把 KeyboardEvent 转换为计算器动作。
 *
 * 动作格式：{ type: 'digit' | 'decimal' | 'operator' | 'equals' | 'clear' | 'backspace' | 'sign' | 'percent', value? }
 * 优先按 event.code 识别小键盘（不受 NumLock 影响），再按 event.key 识别主键盘。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CalculatorKeymap = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const OPERATOR_BY_KEY = Object.freeze({
    '+': '+',
    '-': '-',
    '*': '×',
    '/': '÷',
  });

  /** @param {{ key?: string, code?: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event */
  function mapKey(event) {
    if (!event) return null;
    if (event.ctrlKey || event.metaKey || event.altKey) return null;

    const code = event.code || '';
    if (/^Numpad[0-9]$/.test(code)) {
      return { type: 'digit', value: code.slice(-1) };
    }
    if (code === 'NumpadDecimal') return { type: 'decimal' };
    if (code === 'NumpadAdd') return { type: 'operator', value: '+' };
    if (code === 'NumpadSubtract') return { type: 'operator', value: '-' };
    if (code === 'NumpadMultiply') return { type: 'operator', value: '×' };
    if (code === 'NumpadDivide') return { type: 'operator', value: '÷' };
    if (code === 'NumpadEnter') return { type: 'equals' };

    const key = event.key;
    if (typeof key !== 'string' || key === '') return null;

    if (key.length === 1 && key >= '0' && key <= '9') {
      return { type: 'digit', value: key };
    }
    if (key === '.') return { type: 'decimal' };
    if (Object.prototype.hasOwnProperty.call(OPERATOR_BY_KEY, key)) {
      return { type: 'operator', value: OPERATOR_BY_KEY[key] };
    }
    if (key === 'Enter' || key === '=') return { type: 'equals' };
    if (key === 'Escape' || key === 'Delete' || key === 'c' || key === 'C') {
      return { type: 'clear' };
    }
    if (key === 'Backspace') return { type: 'backspace' };
    if (key === 'F9') return { type: 'sign' };
    if (key === '%') return { type: 'percent' };

    return null;
  }

  return { mapKey };
});
