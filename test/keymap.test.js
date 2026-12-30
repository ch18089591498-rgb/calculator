'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { mapKey } = require('../src/renderer/keymap.js');

test('主键盘数字、小数点与运算符', () => {
  assert.deepEqual(mapKey({ key: '7', code: 'Digit7' }), { type: 'digit', value: '7' });
  assert.deepEqual(mapKey({ key: '0', code: 'Digit0' }), { type: 'digit', value: '0' });
  assert.deepEqual(mapKey({ key: '.', code: 'Period' }), { type: 'decimal' });
  assert.deepEqual(mapKey({ key: '+', code: 'Equal' }), { type: 'operator', value: '+' });
  assert.deepEqual(mapKey({ key: '-', code: 'Minus' }), { type: 'operator', value: '-' });
  assert.deepEqual(mapKey({ key: '*', code: 'Digit8' }), { type: 'operator', value: '×' });
  assert.deepEqual(mapKey({ key: '/', code: 'Slash' }), { type: 'operator', value: '÷' });
});

test('回车、Esc、退格、Delete、F9 与 C 键', () => {
  assert.deepEqual(mapKey({ key: 'Enter', code: 'Enter' }), { type: 'equals' });
  assert.deepEqual(mapKey({ key: '=', code: 'Equal' }), { type: 'equals' });
  assert.deepEqual(mapKey({ key: 'Escape', code: 'Escape' }), { type: 'clear' });
  assert.deepEqual(mapKey({ key: 'Delete', code: 'Delete' }), { type: 'clear' });
  assert.deepEqual(mapKey({ key: 'c', code: 'KeyC' }), { type: 'clear' });
  assert.deepEqual(mapKey({ key: 'C', code: 'KeyC' }), { type: 'clear' });
  assert.deepEqual(mapKey({ key: 'Backspace', code: 'Backspace' }), { type: 'backspace' });
  assert.deepEqual(mapKey({ key: 'F9', code: 'F9' }), { type: 'sign' });
});

test('小键盘按 code 识别，不受 NumLock 影响', () => {
  assert.deepEqual(mapKey({ key: 'End', code: 'Numpad1' }), { type: 'digit', value: '1' });
  assert.deepEqual(mapKey({ key: '7', code: 'Numpad7' }), { type: 'digit', value: '7' });
  // NumLock 关闭时 NumpadDecimal 的 key 是 Delete，不能误判成清除
  assert.deepEqual(mapKey({ key: 'Delete', code: 'NumpadDecimal' }), { type: 'decimal' });
  assert.deepEqual(mapKey({ key: '+', code: 'NumpadAdd' }), { type: 'operator', value: '+' });
  assert.deepEqual(mapKey({ key: '-', code: 'NumpadSubtract' }), { type: 'operator', value: '-' });
  assert.deepEqual(mapKey({ key: '*', code: 'NumpadMultiply' }), { type: 'operator', value: '×' });
  assert.deepEqual(mapKey({ key: '/', code: 'NumpadDivide' }), { type: 'operator', value: '÷' });
  assert.deepEqual(mapKey({ key: 'Enter', code: 'NumpadEnter' }), { type: 'equals' });
});

test('带 Ctrl / Alt / Meta 的组合键不拦截', () => {
  assert.equal(mapKey({ key: 'c', code: 'KeyC', ctrlKey: true }), null);
  assert.equal(mapKey({ key: '1', code: 'Digit1', altKey: true }), null);
  assert.equal(mapKey({ key: 'v', code: 'KeyV', metaKey: true }), null);
});

test('百分号键映射为 percent（Shift+5 或直接 %）', () => {
  assert.deepEqual(mapKey({ key: '%', code: 'Digit5', shiftKey: true }), { type: 'percent' });
  assert.deepEqual(mapKey({ key: '%', code: 'Digit5' }), { type: 'percent' });
  // 带修饰键仍是组合键，不拦截
  assert.equal(mapKey({ key: '%', code: 'Digit5', ctrlKey: true }), null);
  assert.equal(mapKey({ key: '%', code: 'Digit5', altKey: true }), null);
  assert.equal(mapKey({ key: '%', code: 'Digit5', metaKey: true }), null);
});

test('复制、粘贴等 Ctrl 组合键仍返回 null', () => {
  assert.equal(mapKey({ key: 'c', code: 'KeyC', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'C', code: 'KeyC', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'v', code: 'KeyV', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'x', code: 'KeyX', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'a', code: 'KeyA', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'Insert', code: 'Insert', ctrlKey: true }), null);
  assert.equal(mapKey({ key: 'Insert', code: 'Insert', shiftKey: true }), null);
  assert.equal(mapKey({ key: 'v', code: 'KeyV', metaKey: true }), null);
});

test('未映射的按键返回 null', () => {
  assert.equal(mapKey({ key: ',', code: 'Comma' }), null);
  assert.equal(mapKey({ key: 'a', code: 'KeyA' }), null);
  assert.equal(mapKey({ key: 'Tab', code: 'Tab' }), null);
  assert.equal(mapKey({ key: 'F1', code: 'F1' }), null);
  assert.equal(mapKey({ key: ' ', code: 'Space' }), null);
  assert.equal(mapKey({}), null);
  assert.equal(mapKey(null), null);
});
