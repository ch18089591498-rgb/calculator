'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Calculator,
  formatRational,
  ERRORS,
  DEFAULT_FORMAT_OPTIONS,
  ROUNDING_MODES,
  toJSONRational,
  fromJSONRational,
} = require('../src/core/calculator.js');

/** 把按键序列喂给计算器；字符含义与界面按键一致（'√'=平方根，'²'=平方）。 */
function run(sequence) {
  const calc = new Calculator();
  for (const key of sequence) {
    if (key >= '0' && key <= '9') calc.inputDigit(key);
    else if (key === '.') calc.inputDecimal();
    else if (key === '+' || key === '-' || key === '×' || key === '÷') calc.setOperator(key);
    else if (key === '=') calc.equals();
    else if (key === 'C') calc.clear();
    else if (key === '±') calc.toggleSign();
    else if (key === '⌫') calc.backspace();
    else if (key === '%') calc.percent();
    else if (key === '√') calc.squareRoot();
    else if (key === '²') calc.square();
    else throw new Error('测试序列中有未知按键: ' + key);
  }
  return calc;
}

function expectDisplay(sequence, expected, expectedExpression) {
  const calc = run(sequence);
  assert.equal(calc.display, expected, `序列 "${sequence}" 的显示应为 ${expected}`);
  if (expectedExpression !== undefined) {
    assert.equal(calc.expression, expectedExpression, `序列 "${sequence}" 的算式提示应为 ${expectedExpression}`);
  }
  return calc;
}

// ---------------------------------------------------------------------------
// 基本运算
// ---------------------------------------------------------------------------

test('初始状态', () => {
  const calc = new Calculator();
  assert.equal(calc.display, '0');
  assert.equal(calc.expression, '');
  assert.equal(calc.isError, false);
});

test('基本四则运算', () => {
  expectDisplay('2+3=', '5', '2 + 3 =');
  expectDisplay('12+30=', '42', '12 + 30 =');
  expectDisplay('9-12=', '-3', '9 − 12 =');
  expectDisplay('6×7=', '42', '6 × 7 =');
  expectDisplay('8÷2=', '4', '8 ÷ 2 =');
  expectDisplay('0+0=', '0');
  expectDisplay('1000000+1=', '1000001');
});

test('小数运算没有二进制浮点误差', () => {
  expectDisplay('0.1+0.2=', '0.3');
  expectDisplay('0.3-0.1=', '0.2');
  expectDisplay('0.1+0.2-0.3=', '0');
  expectDisplay('1.5×2.5=', '3.75');
  expectDisplay('0.6÷0.2=', '3');
  expectDisplay('1.1×1.1=', '1.21');
});

test('无限小数按 12 位小数四舍五入显示，但内部保持精确', () => {
  expectDisplay('1÷3=', '0.333333333333', '1 ÷ 3 =');
  expectDisplay('2÷3=', '0.666666666667', '2 ÷ 3 =');
  // 中间结果使用精确值，而不是显示出来的舍入值
  expectDisplay('1÷3×3=', '1', '0.333333333333 × 3 =');
  expectDisplay('1÷3×3-1=', '0');
  expectDisplay('2÷3×3=', '2');
});

test('连续运算即时求值（经典计算器语义，从左到右）', () => {
  expectDisplay('2+3×4=', '20', '5 × 4 =');
  expectDisplay('100-10-20=', '70', '90 − 20 =');
  expectDisplay('2×3+4=', '10', '6 + 4 =');
  expectDisplay('100÷5÷2=', '10', '20 ÷ 2 =');
  // 按第二个运算符时就已经算出中间结果
  const calc = run('2+3×');
  assert.equal(calc.display, '5');
  assert.equal(calc.expression, '5 ×');
});

test('连续按运算符只替换运算符', () => {
  expectDisplay('5+×3=', '15', '5 × 3 =');
  expectDisplay('5+-3=', '2', '5 − 3 =');
  expectDisplay('5×÷2=', '2.5', '5 ÷ 2 =');
});

test('等号后按运算符用结果继续计算', () => {
  expectDisplay('2+3=×2=', '10', '5 × 2 =');
  expectDisplay('2+3=-1=', '4', '5 − 1 =');
  expectDisplay('2+3=÷5=', '1', '5 ÷ 5 =');
});

test('运算符后直接按等号，以第一个数作为第二个数', () => {
  expectDisplay('5+=', '10', '5 + 5 =');
  expectDisplay('5-=', '0', '5 − 5 =');
  expectDisplay('5×=', '25', '5 × 5 =');
  expectDisplay('5÷=', '1', '5 ÷ 5 =');
});

test('连续按等号重复上一次运算', () => {
  expectDisplay('2+3==', '8', '5 + 3 =');
  expectDisplay('2+3===', '11', '8 + 3 =');
  expectDisplay('5×2===', '40', '20 × 2 =');
  expectDisplay('10-3==', '4', '7 − 3 =');
  expectDisplay('8÷2==', '2', '4 ÷ 2 =');
});

test('等号后输入数字或小数点开始全新计算', () => {
  expectDisplay('2+3=4', '4', '');
  expectDisplay('2+3=45+1=', '46');
  expectDisplay('2+3=.', '0.', '');
  expectDisplay('2+3=4×2=', '8', '4 × 2 =');
});

test('单独数字按等号', () => {
  expectDisplay('7=', '7', '7 =');
  expectDisplay('7==', '7', '7 =');
  expectDisplay('7=+1=', '8', '7 + 1 =');
  expectDisplay('=', '0', '0 =');
});

// ---------------------------------------------------------------------------
// 输入规则
// ---------------------------------------------------------------------------

test('前导零、小数点处理', () => {
  expectDisplay('0007', '7');
  expectDisplay('0.5', '0.5');
  expectDisplay('.5', '0.5');
  expectDisplay('00.05', '0.05');
  expectDisplay('5..5', '5.5');
  expectDisplay('1.2.3', '1.23');
  expectDisplay('5.', '5.');
});

test('最多输入 15 位有效数字', () => {
  expectDisplay('1234567890123456', '123456789012345');
  expectDisplay('123456789012345.', '123456789012345');
  expectDisplay('0.1111111111111111', '0.111111111111111');
  expectDisplay('999999999999999', '999999999999999');
  // 15 位整数后输入小数点会被忽略，无法再增加位数
  expectDisplay('123456789012345.6', '123456789012345');
});

test('退格只删除正在输入的数字', () => {
  expectDisplay('123⌫', '12');
  expectDisplay('5⌫', '0');
  expectDisplay('0.5⌫', '0.');
  expectDisplay('0.⌫', '0');
  expectDisplay('12.⌫', '12');
  expectDisplay('0.05⌫⌫', '0.');
  // 等待第二个操作数或已出结果时，退格无效
  const waiting = expectDisplay('5+⌫', '5', '5 +');
  waiting.inputDigit('3');
  waiting.equals();
  assert.equal(waiting.display, '8');
  // B5 变更：刚算出结果时按退格会把结果转成可编辑数字并删除一位（5 → 0，算式清空）
  expectDisplay('2+3=⌫', '0', '');
});

test('正负号 ±', () => {
  expectDisplay('5±', '-5');
  expectDisplay('5±±', '5');
  expectDisplay('5±+2=', '-3', '-5 + 2 =');
  expectDisplay('5-±3=', '8', '5 − -3 =');
  // 刚按运算符时按 ±：以负数开始输入第二个操作数
  let calc = run('5+±');
  assert.equal(calc.display, '-0');
  assert.equal(calc.expression, '5 + -0');
  calc.inputDigit('3');
  assert.equal(calc.display, '-3');
  calc.equals();
  assert.equal(calc.display, '2');
  // 初始 0 上按 ± 再输入数字
  expectDisplay('0±5', '-5');
  expectDisplay('0±=', '0');
  // 等号后按 ± 对结果取反，之后可继续运算
  expectDisplay('2+3=±', '-5');
  expectDisplay('2+3=±×2=', '-10', '-5 × 2 =');
  // ± 之后按等号不会再用旧的运算
  expectDisplay('2+3=±=', '-5', '-5 =');
});

// ---------------------------------------------------------------------------
// 错误处理
// ---------------------------------------------------------------------------

test('除以零进入错误态，只接受 C 或新的数字/小数点', () => {
  const calc = expectDisplay('5÷0=', ERRORS.DIV_ZERO, '');
  assert.equal(calc.isError, true);

  calc.setOperator('+');
  calc.backspace();
  calc.toggleSign();
  calc.equals();
  assert.equal(calc.display, ERRORS.DIV_ZERO);
  assert.equal(calc.isError, true);

  calc.inputDigit('7');
  assert.equal(calc.isError, false);
  assert.equal(calc.display, '7');
  calc.inputDigit('1');
  calc.setOperator('+');
  calc.inputDigit('1');
  calc.equals();
  assert.equal(calc.display, '72');
});

test('错误态下 C 清空、小数点开始新数字', () => {
  const viaClear = run('5÷0=C');
  assert.equal(viaClear.display, '0');
  assert.equal(viaClear.isError, false);

  expectDisplay('5÷0=.5', '0.5');
  expectDisplay('0÷0=', ERRORS.DIV_ZERO);
  expectDisplay('8÷0.0=', ERRORS.DIV_ZERO);
});

test('溢出错误态', () => {
  const calc = expectDisplay('100000000000000×100000000000000=', '1E+28');
  calc.setOperator('×');
  calc.inputDigit('1');
  calc.inputDigit('0');
  calc.inputDigit('0');
  calc.equals();
  assert.equal(calc.display, ERRORS.OVERFLOW);
  assert.equal(calc.isError, true);
  assert.equal(calc.expression, '');

  calc.inputDigit('5');
  assert.equal(calc.isError, false);
  assert.equal(calc.display, '5');
});

// ---------------------------------------------------------------------------
// 显示格式：科学计数法与舍入边界
// ---------------------------------------------------------------------------

test('大数进入科学计数法，极大数判为溢出', () => {
  expectDisplay('999999999999999+1=', '1E+15', '999999999999999 + 1 =');
  expectDisplay('999999999999999×10=', '1E+16');
  expectDisplay('100000000000000×100000000000000=', '1E+28');
  // 1e14 × 1e14 × 100 = 1e30，达到溢出上限
  expectDisplay('100000000000000×100000000000000×100=', ERRORS.OVERFLOW);
});

test('小数进入科学计数法的边界', () => {
  expectDisplay('1÷1000000000=', '0.000000001'); // 1e-9：仍用定点
  expectDisplay('1÷10000000000=', '1E-10'); // 1e-10：科学计数法
  expectDisplay('0.00000000012345×1=', '1.2345E-10');
  expectDisplay('1÷10000000000=±', '-1E-10');
});

test('定点显示 12 位小数、四舍五入、去掉末尾 0', () => {
  expectDisplay('1.0000000000004×1=', '1');
  expectDisplay('1.0000000000005×1=', '1.000000000001');
  expectDisplay('0.0000000012345×1=', '0.000000001235');
  expectDisplay('999999999999999+0.5=', '999999999999999.5');
  expectDisplay('1÷8=', '0.125');
});

test('formatRational 直接测试', () => {
  assert.equal(formatRational({ n: 0n, d: 1n }), '0');
  assert.equal(formatRational({ n: -0n, d: 1n }), '0');
  assert.equal(formatRational({ n: 15n, d: 10n }), '1.5');
  assert.equal(formatRational({ n: -1n, d: 3n }), '-0.333333333333');
  assert.equal(formatRational({ n: 1n, d: 1000000000000000n }), '1E-15');
  assert.equal(formatRational({ n: -1234567890123456n, d: 1n }), '-1.23456789012E+15');
});

// ---------------------------------------------------------------------------
// 算式提示
// ---------------------------------------------------------------------------

test('算式提示随输入更新', () => {
  expectDisplay('12+3', '3', '12 + 3');
  expectDisplay('12+3=', '15', '12 + 3 =');
  expectDisplay('12+3+4', '4', '15 + 4');
  expectDisplay('5+×', '5', '5 ×');
  expectDisplay('5×±', '-0', '5 × -0');
  expectDisplay('12+3C', '0', '');
});

// ---------------------------------------------------------------------------
// 格式选项与 formatRational（A8）
// ---------------------------------------------------------------------------

test('formatRational 固定小数位', () => {
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: 2 }), '1.50');
  assert.equal(formatRational({ n: 1n, d: 3n }, { decimals: 2 }), '0.33');
  assert.equal(formatRational({ n: 2n, d: 3n }, { decimals: 2 }), '0.67');
  assert.equal(formatRational({ n: -3n, d: 2n }, { decimals: 2 }), '-1.50');
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: 0 }), '2');
  assert.equal(formatRational({ n: 12345n, d: 10n }, { decimals: 3 }), '1234.500');
  assert.equal(formatRational({ n: 0n, d: 1n }, { decimals: 2 }), '0.00');
  assert.equal(formatRational({ n: 0n, d: 1n }, { decimals: 0 }), '0');
  assert.equal(formatRational({ n: 1n, d: 3n }, { decimals: 'auto' }), '0.333333333333');
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: null }), '1.5');
});

test('formatRational 四种舍入模式', () => {
  assert.equal(formatRational({ n: 5n, d: 2n }, { decimals: 0, rounding: 'half-up' }), '3');
  assert.equal(formatRational({ n: 5n, d: 2n }, { decimals: 0, rounding: 'half-even' }), '2');
  assert.equal(formatRational({ n: 7n, d: 2n }, { decimals: 0, rounding: 'half-even' }), '4');
  assert.equal(formatRational({ n: -5n, d: 2n }, { decimals: 0, rounding: 'half-even' }), '-2');
  assert.equal(formatRational({ n: -7n, d: 2n }, { decimals: 0, rounding: 'half-even' }), '-4');
  assert.equal(formatRational({ n: 21n, d: 10n }, { decimals: 0, rounding: 'up' }), '3');
  assert.equal(formatRational({ n: 29n, d: 10n }, { decimals: 0, rounding: 'down' }), '2');
  assert.equal(formatRational({ n: -21n, d: 10n }, { decimals: 0, rounding: 'up' }), '-3');
  assert.equal(formatRational({ n: -29n, d: 10n }, { decimals: 0, rounding: 'down' }), '-2');
  assert.equal(formatRational({ n: 2n, d: 1n }, { decimals: 0, rounding: 'up' }), '2');
  assert.equal(formatRational({ n: 19n, d: 100n }, { decimals: 1, rounding: 'up' }), '0.2');
  assert.equal(formatRational({ n: 19n, d: 100n }, { decimals: 1, rounding: 'down' }), '0.1');
  // auto 规则（12 位小数）也使用指定舍入模式
  assert.equal(formatRational({ n: 125n, d: 1000n }, { decimals: 2, rounding: 'half-even' }), '0.12');
  assert.equal(formatRational({ n: 10000000000005n, d: 10000000000000n }, { rounding: 'down' }), '1');
  assert.equal(formatRational({ n: 10000000000005n, d: 10000000000000n }, { rounding: 'half-up' }), '1.000000000001');
});

test('formatRational 科学计数法使用舍入模式且不分组', () => {
  const n = 9999999999999500n; // 9.9999999999995E+15
  assert.equal(formatRational({ n, d: 1n }, { rounding: 'half-up' }), '1E+16');
  assert.equal(formatRational({ n, d: 1n }, { rounding: 'down' }), '9.99999999999E+15');
  assert.equal(formatRational({ n, d: 1n }, { rounding: 'up' }), '1E+16');
  assert.equal(formatRational({ n, d: 1n }, { rounding: 'half-even' }), '1E+16');
  // decimals 不改变科学计数法（仍为 12 位有效数字），也不加千分位
  assert.equal(
    formatRational({ n: 1234567890123456n, d: 1n }, { useGrouping: true, decimals: 2 }),
    '1.23456789012E+15'
  );
  assert.equal(formatRational({ n: 1n, d: 1000000000000000n }, { useGrouping: true, decimals: 4 }), '1E-15');
});

test('formatRational 千分位分组', () => {
  assert.equal(formatRational({ n: 123456789n, d: 100n }, { useGrouping: true }), '1,234,567.89');
  assert.equal(formatRational({ n: -123456789n, d: 100n }, { useGrouping: true }), '-1,234,567.89');
  assert.equal(formatRational({ n: 1n, d: 2n }, { useGrouping: true }), '0.5');
  assert.equal(formatRational({ n: 1234n, d: 1n }, { useGrouping: true }), '1,234');
  assert.equal(formatRational({ n: 123n, d: 1n }, { useGrouping: true }), '123');
  assert.equal(formatRational({ n: -1234n, d: 1n }, { useGrouping: true }), '-1,234');
  assert.equal(formatRational({ n: 123456789n, d: 1n }, { useGrouping: false }), '123456789');
  assert.equal(formatRational({ n: 12345n, d: 10n }, { useGrouping: true, decimals: 2 }), '1,234.50');
  assert.equal(formatRational({ n: 1234n, d: 1n }, { useGrouping: true, decimals: 0 }), '1,234');
});

test('formatRational 无效选项回退默认，导出常量冻结', () => {
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: 13 }), '1.5');
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: -1 }), '1.5');
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: 1.5 }), '1.5');
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: '2' }), '1.5');
  assert.equal(formatRational({ n: 3n, d: 2n }, { rounding: 'weird' }), '1.5');
  assert.equal(formatRational({ n: 1234567n, d: 1n }, { useGrouping: 'yes' }), '1234567');
  assert.equal(formatRational({ n: 3n, d: 2n }, null), '1.5');
  assert.equal(formatRational({ n: 3n, d: 2n }, undefined), '1.5');
  // 部分字段有效、部分无效：有效字段仍生效
  assert.equal(formatRational({ n: 3n, d: 2n }, { decimals: 2, rounding: 'weird' }), '1.50');

  assert.deepEqual(DEFAULT_FORMAT_OPTIONS, { useGrouping: false, decimals: null, rounding: 'half-up' });
  assert.equal(Object.isFrozen(DEFAULT_FORMAT_OPTIONS), true);
  assert.deepEqual([...ROUNDING_MODES], ['half-up', 'half-even', 'up', 'down']);
  assert.equal(Object.isFrozen(ROUNDING_MODES), true);
  assert.equal(Object.isFrozen(ERRORS), true);
  assert.equal(ERRORS.INVALID_INPUT, '无效输入');
});

test('setFormatOptions 合并校验并立即重绘 display 与 expression', () => {
  const calc = run('2+3=');
  assert.equal(calc.display, '5');
  assert.deepEqual(calc.formatOptions, DEFAULT_FORMAT_OPTIONS);

  const returned = calc.setFormatOptions({ useGrouping: true, decimals: 2 });
  assert.deepEqual(returned, { useGrouping: true, decimals: 2, rounding: 'half-up' });
  assert.equal(calc.display, '5.00');
  assert.equal(calc.expression, '2.00 + 3.00 =');

  // 返回的是浅拷贝
  returned.decimals = 5;
  assert.equal(calc.formatOptions.decimals, 2);

  // 无效值忽略、保持原值
  const same = calc.setFormatOptions({ useGrouping: 'no', decimals: 13, rounding: 'bogus' });
  assert.deepEqual(same, { useGrouping: true, decimals: 2, rounding: 'half-up' });
  calc.setFormatOptions({ rounding: 'down', decimals: 'auto' });
  assert.deepEqual(calc.formatOptions, { useGrouping: true, decimals: 'auto', rounding: 'down' });
  calc.setFormatOptions({ decimals: null });
  assert.equal(calc.formatOptions.decimals, null);
  calc.setFormatOptions(null);
  assert.deepEqual(calc.formatOptions, { useGrouping: true, decimals: null, rounding: 'down' });
});

test('格式选项作用于进行中的算式、固定小数位舍入', () => {
  const waiting = run('2+');
  waiting.setFormatOptions({ useGrouping: true });
  assert.equal(waiting.display, '2');
  assert.equal(waiting.expression, '2 +');
  for (const ch of '1000') waiting.inputDigit(ch);
  assert.equal(waiting.display, '1,000');
  assert.equal(waiting.expression, '2 + 1,000');
  waiting.equals();
  assert.equal(waiting.expression, '2 + 1,000 =');
  assert.equal(waiting.display, '1,002');

  const eighth = run('1÷8=');
  eighth.setFormatOptions({ decimals: 2, rounding: 'half-even' });
  assert.equal(eighth.display, '0.12');
  eighth.setFormatOptions({ rounding: 'half-up' });
  assert.equal(eighth.display, '0.13');
  eighth.setFormatOptions({ rounding: 'down' });
  assert.equal(eighth.display, '0.12');
  eighth.setFormatOptions({ decimals: 0, rounding: 'up' });
  assert.equal(eighth.display, '1');
  eighth.equals();
  assert.equal(eighth.expression, '1 ÷ 8 =');
  assert.equal(eighth.display, '1');
});

test('千分位作用于正在输入的 entry，copyText 永不分组', () => {
  const calc = new Calculator();
  calc.setFormatOptions({ useGrouping: true });
  for (const ch of '1234567') calc.inputDigit(ch);
  assert.equal(calc.display, '1,234,567');
  assert.equal(calc.copyText, '1234567');
  assert.equal(calc.expression, '');

  calc.clear();
  for (const ch of '1234') calc.inputDigit(ch);
  calc.inputDecimal();
  assert.equal(calc.display, '1,234.');
  assert.equal(calc.copyText, '1234.');

  calc.clear();
  for (const ch of '1234') calc.inputDigit(ch);
  calc.inputDecimal();
  calc.inputDigit('5');
  calc.toggleSign();
  assert.equal(calc.display, '-1,234.5');
  assert.equal(calc.copyText, '-1234.5');

  const pending = run('1234567+');
  pending.setFormatOptions({ useGrouping: true });
  assert.equal(pending.display, '1,234,567');
  assert.equal(pending.expression, '1,234,567 +');
  assert.equal(pending.copyText, '1234567');

  const result = run('1000000+0.5=');
  result.setFormatOptions({ useGrouping: true });
  assert.equal(result.display, '1,000,000.5');
  assert.equal(result.copyText, '1000000.5');
  assert.equal(result.expression, '1,000,000 + 0.5 =');
  result.setFormatOptions({ decimals: 2 });
  assert.equal(result.copyText, '1000000.50');
  assert.equal(result.display, '1,000,000.50');

  const err = run('5÷0=');
  assert.equal(err.copyText, '');
  const initial = new Calculator();
  assert.equal(initial.copyText, '0');
});

// ---------------------------------------------------------------------------
// 百分号（A1）
// ---------------------------------------------------------------------------

test('percent：加、减按被加数/被减数计算', () => {
  expectDisplay('200+10%=', '220', '200 + 20 =');
  expectDisplay('200-10%=', '180', '200 − 20 =');
  expectDisplay('1000+50%=', '1500', '1000 + 500 =');

  const mid = expectDisplay('200+10%', '20', '200 + 20');
  mid.inputDigit('5');
  assert.equal(mid.display, '5');
  assert.equal(mid.expression, '200 + 5');
  mid.equals();
  assert.equal(mid.display, '205');
  assert.equal(mid.expression, '200 + 5 =');

  // 没有当前值时（如 "200+%"）忽略，不改变 pendingOp
  mid.clear();
  expectDisplay('200+%', '200', '200 +');
  expectDisplay('200+%5=', '205', '200 + 5 =');
});

test('percent：乘、除及无 pending 情况', () => {
  expectDisplay('200×10%=', '20', '200 × 0.1 =');
  expectDisplay('200÷10%=', '2000', '200 ÷ 0.1 =');

  const noPending = expectDisplay('50%', '0.5', '');
  assert.equal(noPending.justEvaluated, true);
  assert.deepEqual(noPending.currentValue(), { n: 1n, d: 2n });
  noPending.equals();
  assert.equal(noPending.display, '0.5');
  assert.equal(noPending.expression, '0.5 =');
  assert.deepEqual(noPending.lastRecord, {
    expression: '0.5 =',
    result: '0.5',
    value: { n: '1', d: '2' },
  });

  // 结果 5 的 10%
  expectDisplay('2+3=×10%=', '0.5', '5 × 0.1 =');

  // 无 pending 时百分号后输入数字开始全新计算
  expectDisplay('50%7', '7', '');
  // 有 pending 时百分号后输入数字替换该操作数并保留 pending
  const replace = run('200+10%');
  replace.inputDigit('7');
  replace.equals();
  assert.equal(replace.display, '207');
  assert.equal(replace.expression, '200 + 7 =');

  // 初始状态百分号为 0
  const zero = run('%');
  assert.equal(zero.display, '0');
  assert.equal(zero.expression, '');
  zero.equals();
  assert.equal(zero.expression, '0 =');
  // 等待第二操作数按下 % 后可直接按 =
  expectDisplay('5+%3=', '8', '5 + 3 =');
  expectDisplay('80+10%=', '88', '80 + 8 =');
});

test('percent：错误态忽略、溢出进入 OVERFLOW', () => {
  const err = run('5÷0=');
  err.percent();
  assert.equal(err.display, ERRORS.DIV_ZERO);
  assert.equal(err.isError, true);

  const over = run('100000000000000×100000000000000=+100000000000000%');
  assert.equal(over.isError, true);
  assert.equal(over.display, ERRORS.OVERFLOW);
  assert.equal(over.expression, '');
  assert.equal(over.lastRecord, null);
});

// ---------------------------------------------------------------------------
// 记忆键（A2）
// ---------------------------------------------------------------------------

test('记忆键：MS / MR / MC 与 getter', () => {
  const calc = new Calculator();
  assert.equal(calc.hasMemory, false);
  assert.equal(calc.memory, null);
  calc.memoryRecall(); // 无记忆时忽略
  assert.equal(calc.display, '0');

  calc.inputDigit('5');
  calc.memoryStore();
  assert.equal(calc.hasMemory, true);
  assert.deepEqual(calc.memory, { n: 5n, d: 1n });
  // getter 返回副本
  const copy = calc.memory;
  copy.n = 99n;
  assert.deepEqual(calc.memory, { n: 5n, d: 1n });

  // MR 载入当前值并保留记忆
  calc.clear();
  assert.equal(calc.hasMemory, true);
  calc.memoryRecall();
  assert.equal(calc.display, '5');
  assert.equal(calc.expression, '');
  calc.equals();
  assert.equal(calc.expression, '5 =');

  calc.memoryClear();
  assert.equal(calc.hasMemory, false);
  assert.equal(calc.memory, null);
  calc.memoryRecall();
  assert.equal(calc.display, '5');

  // 错误态下 MR / MS / M+ / M- 忽略，MC 仍可清空
  const err = run('5÷0=');
  err.memoryStore();
  err.memoryRecall();
  err.memoryAdd();
  err.memorySubtract();
  assert.equal(err.hasMemory, false);
  assert.equal(err.display, ERRORS.DIV_ZERO);
});

test('记忆键：M+ / M- 空记忆起步且不改变显示', () => {
  const c = new Calculator();
  c.inputDigit('7');
  c.memorySubtract();
  assert.deepEqual(c.memory, { n: -7n, d: 1n });
  assert.equal(c.display, '7');
  assert.equal(c.expression, '');

  c.clear();
  c.inputDigit('2');
  c.memoryAdd(); // -7 + 2
  assert.deepEqual(c.memory, { n: -5n, d: 1n });
  assert.equal(c.display, '2');
  c.memorySubtract(); // -5 - 2
  assert.deepEqual(c.memory, { n: -7n, d: 1n });
  assert.equal(c.display, '2');

  const c2 = run('5+3');
  c2.memoryAdd(); // 空记忆：5 + 3? 当前值是正在输入的 3，不是算式结果
  assert.deepEqual(c2.memory, { n: 3n, d: 1n });
  assert.equal(c2.display, '3');
  assert.equal(c2.expression, '5 + 3');

  const c3 = new Calculator();
  c3.inputDigit('6');
  c3.memoryAdd();
  assert.deepEqual(c3.memory, { n: 6n, d: 1n });
  // clear 保留记忆
  c3.clear();
  assert.equal(c3.hasMemory, true);
});

test('记忆键：MR 在 pending 中作为第二操作数与输入替换', () => {
  const calc = run('10+');
  calc.memoryStore(); // 等待第二操作数时当前值为 accumulator 10
  assert.deepEqual(calc.memory, { n: 10n, d: 1n });
  calc.inputDigit('4');
  assert.equal(calc.expression, '10 + 4');
  calc.memoryRecall();
  assert.equal(calc.display, '10');
  assert.equal(calc.expression, '10 + 10');
  calc.inputDigit('6'); // 输入数字替换 MR 载入的操作数，保留 pending
  assert.equal(calc.display, '6');
  assert.equal(calc.expression, '10 + 6');
  calc.memoryRecall();
  calc.equals();
  assert.equal(calc.display, '20');
  assert.equal(calc.expression, '10 + 10 =');
});

test('记忆键：M+ / M- 溢出时进入错误态且 memory 保持原值', () => {
  const calc = run('100000000000000×100000000000000=×90='); // 1e28 × 90 = 9E+29
  assert.equal(calc.display, '9E+29');
  calc.memoryStore();
  const nineE29 = { n: 9n * 10n ** 29n, d: 1n };
  assert.deepEqual(calc.memory, nineE29);

  calc.clear();
  calc.memoryRecall();
  assert.equal(calc.display, '9E+29');
  calc.memoryAdd(); // 9E+29 + 9E+29 = 1.8E+30 溢出
  assert.equal(calc.isError, true);
  assert.equal(calc.display, ERRORS.OVERFLOW);
  assert.equal(calc.expression, '');
  assert.deepEqual(calc.memory, nineE29);

  calc.clear();
  calc.memoryRecall();
  assert.equal(calc.display, '9E+29');
  calc.memorySubtract(); // 9E+29 - 9E+29 = 0，不溢出
  assert.equal(calc.isError, false);
  assert.deepEqual(calc.memory, { n: 0n, d: 1n });
});

// ---------------------------------------------------------------------------
// 一元运算（A5）
// ---------------------------------------------------------------------------

test('square：pending、结果与溢出', () => {
  expectDisplay('5+3²=', '14', '5 + 9 =');
  const mid = expectDisplay('5+3²', '9', '5 + 9');
  mid.inputDigit('4');
  assert.equal(mid.display, '4');
  assert.equal(mid.expression, '5 + 4');
  mid.equals();
  assert.equal(mid.display, '9');

  expectDisplay('9²', '81', '');
  expectDisplay('9²=', '81', '81 =');
  expectDisplay('3²²', '81', '');
  const afterEq = expectDisplay('2+3=²', '25', '');
  afterEq.equals();
  assert.equal(afterEq.display, '25');
  assert.equal(afterEq.expression, '25 =');
  expectDisplay('5+²', '5', '5 +'); // 等待第二操作数且无当前值时忽略

  const over = run('100000000000000×100000000000000=²'); // (1e28)² 溢出
  assert.equal(over.isError, true);
  assert.equal(over.display, ERRORS.OVERFLOW);
  assert.equal(over.expression, '');
});

test('reciprocal：pending、结果、除零与溢出', () => {
  const r = new Calculator();
  r.inputDigit('4');
  r.reciprocal();
  assert.equal(r.display, '0.25');
  assert.equal(r.expression, '');
  r.equals();
  assert.equal(r.display, '0.25');
  assert.equal(r.expression, '0.25 =');

  const p = run('5+4');
  p.reciprocal();
  assert.equal(p.display, '0.25');
  assert.equal(p.expression, '5 + 0.25');
  p.equals();
  assert.equal(p.display, '5.25');
  assert.equal(p.expression, '5 + 0.25 =');

  const zero = run('0');
  zero.reciprocal();
  assert.equal(zero.isError, true);
  assert.equal(zero.display, ERRORS.DIV_ZERO);
  assert.equal(zero.lastRecord, null);

  const zeroPending = run('5-5=');
  zeroPending.reciprocal();
  assert.equal(zeroPending.display, ERRORS.DIV_ZERO);

  const waiting = expectDisplay('5+', '5', '5 +');
  waiting.reciprocal();
  assert.equal(waiting.display, '5');
  assert.equal(waiting.expression, '5 +');

  const over = new Calculator();
  over.loadValue({ n: 1n, d: 10n ** 30n });
  over.reciprocal();
  assert.equal(over.isError, true);
  assert.equal(over.display, ERRORS.OVERFLOW);

  const err = run('5÷0=');
  err.reciprocal();
  err.square();
  err.squareRoot();
  assert.equal(err.display, ERRORS.DIV_ZERO);
});

test('squareRoot：精确有理数、负数与 pending', () => {
  expectDisplay('9√', '3', '');
  expectDisplay('9√=', '3', '3 =');
  expectDisplay('9√+1=', '4', '3 + 1 =');
  expectDisplay('0√', '0', '');
  expectDisplay('5+4√=', '7', '5 + 2 =');
  expectDisplay('9√²', '9', '');
  expectDisplay('5+√', '5', '5 +');

  // 分数精确平方根：√(9/4) = 3/2，内部精确
  const fr = new Calculator();
  fr.loadValue({ n: 9n, d: 4n });
  fr.squareRoot();
  assert.equal(fr.display, '1.5');
  assert.equal(fr.expression, '');
  assert.deepEqual(fr.currentValue(), { n: 3n, d: 2n });
  fr.setOperator('×');
  fr.inputDigit('2');
  fr.equals();
  assert.equal(fr.display, '3');
  assert.equal(fr.expression, '1.5 × 2 =');

  // 小数平方数 0.25 → 0.5
  const q = run('0.25√');
  assert.equal(q.display, '0.5');
  assert.deepEqual(q.currentValue(), { n: 1n, d: 2n });

  // 负数 → 无效输入
  const neg = run('9±√');
  assert.equal(neg.isError, true);
  assert.equal(neg.display, ERRORS.INVALID_INPUT);
  assert.equal(neg.expression, '');
  neg.squareRoot();
  assert.equal(neg.display, ERRORS.INVALID_INPUT);
});

test('squareRoot：无理数近似到 18 位小数并正确显示', () => {
  const two = run('2√');
  assert.equal(two.display, '1.414213562373');
  assert.equal(two.expression, '');
  assert.equal(two.currentValue().d, 10n ** 18n);
  assert.equal(two.currentValue().n, 1414213562373095049n);
  two.equals();
  assert.equal(two.display, '1.414213562373');
  assert.equal(two.expression, '1.414213562373 =');
  assert.deepEqual(two.lastRecord.value, { n: '1414213562373095049', d: '1000000000000000000' });

  // 大数平方根
  const big = new Calculator();
  big.loadValue({ n: 10n ** 28n, d: 1n });
  big.squareRoot();
  assert.equal(big.display, '100000000000000');
  big.equals();
  assert.equal(big.expression, '100000000000000 =');

  // 显示设置改变时近似值按设置舍入
  const three = run('3√');
  assert.equal(three.display, '1.732050807569');
  three.setFormatOptions({ decimals: 4, rounding: 'down' });
  assert.equal(three.display, '1.7320');
});

// ---------------------------------------------------------------------------
// loadValue
// ---------------------------------------------------------------------------

test('loadValue：普通载入、pending 保留与数字替换', () => {
  const calc = new Calculator();
  assert.equal(calc.loadValue({ n: 7n, d: 2n }), true);
  assert.equal(calc.display, '3.5');
  assert.equal(calc.expression, '');
  calc.setOperator('+');
  calc.inputDigit('1');
  calc.equals();
  assert.equal(calc.display, '4.5');
  // 刚计算完载入 → 开始新数
  assert.equal(calc.loadValue({ n: 10n, d: 1n }), true);
  assert.equal(calc.display, '10');
  assert.equal(calc.expression, '');
  assert.equal(calc.justEvaluated, false);
  calc.setOperator('×');
  calc.inputDigit('3');
  calc.equals();
  assert.equal(calc.display, '30');
  assert.equal(calc.expression, '10 × 3 =');

  // 无 pending、非 justEvaluated 时成为显示值，后续运算符/等号基于它
  const c2 = new Calculator();
  assert.equal(c2.loadValue({ n: 5n, d: 1n }), true);
  assert.equal(c2.display, '5');
  c2.setOperator('-');
  c2.inputDigit('2');
  c2.equals();
  assert.equal(c2.display, '3');
  assert.equal(c2.expression, '5 − 2 =');

  // pending 时保留 pending/accumulator
  const c3 = run('5+');
  assert.equal(c3.loadValue({ n: 1n, d: 4n }), true);
  assert.equal(c3.display, '0.25');
  assert.equal(c3.expression, '5 + 0.25');
  c3.equals();
  assert.equal(c3.display, '5.25');
  assert.equal(c3.expression, '5 + 0.25 =');

  // 输入数字/小数点替换载入的操作数并保留 pending
  const c4 = run('5+');
  c4.loadValue({ n: 1n, d: 4n });
  c4.inputDigit('2');
  assert.equal(c4.display, '2');
  assert.equal(c4.expression, '5 + 2');
  c4.inputDecimal();
  assert.equal(c4.display, '2.');
  assert.equal(c4.expression, '5 + 2.');
  c4.equals();
  assert.equal(c4.display, '7');
});

test('loadValue：溢出、错误态、非法参数与记忆', () => {
  const calc = run('12+3');
  assert.equal(calc.loadValue({ n: 10n ** 30n, d: 1n }), false);
  assert.equal(calc.isError, true);
  assert.equal(calc.display, ERRORS.OVERFLOW);
  assert.equal(calc.expression, '');
  // 错误态下载入合法值先 clear
  assert.equal(calc.loadValue({ n: 4n, d: 1n }), true);
  assert.equal(calc.isError, false);
  assert.equal(calc.display, '4');
  // 非法参数返回 false 且不改变状态
  assert.equal(calc.loadValue(null), false);
  assert.equal(calc.loadValue({ n: 1, d: 2 }), false);
  assert.equal(calc.loadValue({ n: 1n, d: 0n }), false);
  assert.equal(calc.loadValue({ n: 1n, d: -2n }), false);
  assert.equal(calc.loadValue({ n: 5n, d: 0n }), false);
  assert.equal(calc.display, '4');
  assert.equal(calc.isError, false);

  // 不改变 memory
  const c = new Calculator();
  c.inputDigit('9');
  c.memoryStore();
  c.loadValue({ n: 1n, d: 2n });
  assert.deepEqual(c.memory, { n: 9n, d: 1n });
});

// ---------------------------------------------------------------------------
// paste（B1）
// ---------------------------------------------------------------------------

test('paste：数字字面量（分组、符号、科学计数法、全角）', () => {
  let c = new Calculator();
  assert.equal(c.paste('1,234.5'), true);
  assert.equal(c.display, '1234.5');
  assert.equal(c.copyText, '1234.5');
  c = new Calculator();
  assert.equal(c.paste('-12.5'), true);
  assert.equal(c.display, '-12.5');
  c = new Calculator();
  assert.equal(c.paste('+0.25'), true);
  assert.equal(c.display, '0.25');
  c = new Calculator();
  assert.equal(c.paste('1.5e3'), true);
  assert.equal(c.display, '1500');
  c = new Calculator();
  assert.equal(c.paste('1.5E-3'), true);
  assert.equal(c.display, '0.0015');
  c = new Calculator();
  assert.equal(c.paste('1e6'), true);
  assert.equal(c.display, '1000000');
  c = new Calculator();
  assert.equal(c.paste('1,234,567'), true);
  assert.equal(c.display, '1234567');
  c = new Calculator();
  assert.equal(c.paste('1,234.5e2'), true);
  assert.equal(c.display, '123450');
  c = new Calculator();
  assert.equal(c.paste(' 42 '), true);
  assert.equal(c.display, '42');
  c = new Calculator();
  assert.equal(c.paste('１２３４．５'), true);
  assert.equal(c.display, '1234.5');
  c = new Calculator();
  assert.equal(c.paste('0'), true);
  assert.equal(c.display, '0');
});

test('paste：覆盖已有输入、清空错误态、溢出返回 true', () => {
  const pending = run('5+3');
  assert.equal(pending.paste('7'), true);
  assert.equal(pending.display, '7');
  assert.equal(pending.expression, '5 + 7');
  pending.equals();
  assert.equal(pending.display, '12');

  const err = run('5÷0=');
  assert.equal(err.paste('8'), true);
  assert.equal(err.isError, false);
  assert.equal(err.display, '8');

  const over = new Calculator();
  over.inputDigit('5');
  assert.equal(over.paste('1e30'), true);
  assert.equal(over.isError, true);
  assert.equal(over.display, ERRORS.OVERFLOW);

  const over2 = new Calculator();
  assert.equal(over2.paste('9'.repeat(31)), true);
  assert.equal(over2.isError, true);
  assert.equal(over2.display, ERRORS.OVERFLOW);
  // 恰好 9E+29 仍合法，不溢出
  const max = new Calculator();
  assert.equal(max.paste('9' + '0'.repeat(29)), true);
  assert.equal(max.isError, false);
  assert.equal(max.display, '9E+29');

  const over3 = run('5÷0=');
  assert.equal(over3.paste('1e30'), true);
  assert.equal(over3.isError, true);
  assert.equal(over3.display, ERRORS.OVERFLOW);
});

test('paste：算式从左到右执行（含可选等号、符号与全角）', () => {
  let c = new Calculator();
  assert.equal(c.paste('12+3×4='), true);
  assert.equal(c.display, '60');
  assert.equal(c.expression, '15 × 4 =');
  assert.deepEqual(c.lastRecord, {
    expression: '15 × 4 =',
    result: '60',
    value: { n: '60', d: '1' },
  });

  c = new Calculator();
  assert.equal(c.paste('12 + 3 × 4'), true);
  assert.equal(c.display, '60');

  c = new Calculator();
  assert.equal(c.paste('10-2-3='), true);
  assert.equal(c.display, '5');

  c = new Calculator();
  assert.equal(c.paste('1÷3+1='), true);
  assert.equal(c.display, '1.333333333333');

  c = run('99+');
  assert.equal(c.paste('-2×3='), true);
  assert.equal(c.display, '-6');
  assert.equal(c.expression, '-2 × 3 =');

  c = new Calculator();
  assert.equal(c.paste('１２*3/4='), true);
  assert.equal(c.display, '9');
  assert.equal(c.expression, '36 ÷ 4 =');

  c = new Calculator();
  assert.equal(c.paste('-5+2='), true);
  assert.equal(c.display, '-3');

  c = new Calculator();
  assert.equal(c.paste('1e3+2.5='), true);
  assert.equal(c.display, '1002.5');

  c = new Calculator();
  assert.equal(c.paste('5='), true);
  assert.equal(c.display, '5');
  assert.equal(c.expression, '5 =');

  // 使用当前格式选项显示
  c = new Calculator();
  c.setFormatOptions({ useGrouping: true, decimals: 2 });
  assert.equal(c.paste('1000+234.5='), true);
  assert.equal(c.display, '1,234.50');
  assert.equal(c.expression, '1,000.00 + 234.50 =');
});

test('paste：算式溢出或除零时中途停止并保留错误态', () => {
  let c = new Calculator();
  assert.equal(c.paste('100000000000000×100000000000000×100='), true);
  assert.equal(c.isError, true);
  assert.equal(c.display, ERRORS.OVERFLOW);
  assert.equal(c.expression, '');

  c = new Calculator();
  assert.equal(c.paste('5÷0+1='), true);
  assert.equal(c.isError, true);
  assert.equal(c.display, ERRORS.DIV_ZERO);
  assert.equal(c.expression, '');

  c = new Calculator();
  assert.equal(c.paste('1+1e30='), true);
  assert.equal(c.isError, true);
  assert.equal(c.display, ERRORS.OVERFLOW);

  c = new Calculator();
  c.inputDigit('9');
  c.memoryStore();
  assert.equal(c.paste('2×3='), true);
  assert.equal(c.display, '6');
  assert.deepEqual(c.memory, { n: 9n, d: 1n });
});

test('paste：非法输入返回 false 且状态不变', () => {
  const calc = run('12+3');
  const before = calc.snapshot();
  const badInputs = [
    'hello',
    '',
    '   ',
    '1e',
    '1e+',
    '--5',
    '12abc',
    '1,23',
    '1,23+4=',
    '1..2',
    '2×-3',
    '2×+3',
    '2++3',
    '+',
    '-',
    '.',
    '5+',
    '1+2==',
    '1 2',
    '12 34',
    '1e -3',
    '1/0x',
  ];
  for (const bad of badInputs) {
    assert.equal(calc.paste(bad), false, `应拒绝 ${JSON.stringify(bad)}`);
  }
  assert.equal(calc.paste(null), false);
  assert.equal(calc.paste(undefined), false);
  assert.equal(calc.paste(123), false);
  assert.equal(calc.paste({}), false);
  assert.equal(calc.paste(['1']), false);
  assert.deepEqual(calc.snapshot(), before);

  // 错误态下非法输入不改变错误态
  const err = run('5÷0=');
  assert.equal(err.paste('oops'), false);
  assert.equal(err.paste('1,23'), false);
  assert.equal(err.isError, true);
  assert.equal(err.display, ERRORS.DIV_ZERO);
});

// ---------------------------------------------------------------------------
// backspace 编辑结果（B5）
// ---------------------------------------------------------------------------

test('backspace：刚算出结果时转为可编辑数字再删除一位', () => {
  expectDisplay('5=⌫', '0', '');
  const d1 = expectDisplay('25÷2=⌫', '12.', '');
  assert.equal(d1.justEvaluated, false);
  d1.inputDigit('5');
  assert.equal(d1.display, '12.5');
  assert.equal(d1.expression, '');
  d1.equals();
  assert.equal(d1.expression, '12.5 =');

  expectDisplay('1÷3=⌫', '0.33333333333', '');
  expectDisplay('1÷8=⌫', '0.12', '');

  // 负数结果
  const neg = run('0-12.5=⌫');
  assert.equal(neg.display, '-12.');
  assert.equal(neg.expression, '');
  neg.inputDigit('3');
  assert.equal(neg.display, '-12.3');
  expectDisplay('2+3=±⌫', '0', '');

  // 无 pending 的百分号结果同样可编辑
  const pct = run('50%⌫');
  assert.equal(pct.display, '0.');
});

test('backspace：不受格式选项影响，科学计数法结果忽略退格', () => {
  const sci = run('999999999999999+1=⌫');
  assert.equal(sci.display, '1E+15');
  assert.equal(sci.expression, '999999999999999 + 1 =');
  sci.inputDigit('7');
  assert.equal(sci.display, '7');
  assert.equal(sci.expression, '');

  expectDisplay('1÷10000000000=⌫', '1E-10', '1 ÷ 10000000000 =');

  const fmt = run('25÷2=');
  fmt.setFormatOptions({ useGrouping: true, decimals: 4 });
  assert.equal(fmt.display, '12.5000');
  fmt.backspace();
  assert.equal(fmt.display, '12.');
  assert.equal(fmt.copyText, '12.');
  fmt.inputDigit('5');
  assert.equal(fmt.display, '12.5');
  assert.equal(fmt.copyText, '12.5');
  assert.equal(fmt.expression, '');

  // 载入值或等待第二操作数时退格无效
  const loaded = new Calculator();
  loaded.loadValue({ n: 7n, d: 1n });
  loaded.backspace();
  assert.equal(loaded.display, '7');
  assert.equal(loaded.copyText, '7');
});

// ---------------------------------------------------------------------------
// equals 与 lastRecord
// ---------------------------------------------------------------------------

test('equals：成功分支记录 lastRecord', () => {
  const calc = run('2+3=');
  assert.deepEqual(calc.lastRecord, {
    expression: '2 + 3 =',
    result: '5',
    value: { n: '5', d: '1' },
  });

  // 重复等号分支
  calc.equals();
  assert.deepEqual(calc.lastRecord, {
    expression: '5 + 3 =',
    result: '8',
    value: { n: '8', d: '1' },
  });

  // 单数字分支
  const single = run('7=');
  assert.deepEqual(single.lastRecord, {
    expression: '7 =',
    result: '7',
    value: { n: '7', d: '1' },
  });

  // 精确值保存为有理数，即使显示被舍入
  const frac = run('1÷3=');
  assert.equal(frac.lastRecord.expression, '1 ÷ 3 =');
  assert.equal(frac.lastRecord.result, '0.333333333333');
  assert.deepEqual(frac.lastRecord.value, { n: '1', d: '3' });

  // 显示格式变化不影响已记录文本
  frac.setFormatOptions({ decimals: 2, useGrouping: true });
  assert.equal(frac.display, '0.33');
  assert.equal(frac.lastRecord.result, '0.333333333333');
  assert.deepEqual(frac.lastRecord.value, { n: '1', d: '3' });
});

test('equals：clear、错误与溢出时清空 lastRecord', () => {
  const cleared = run('2+3=');
  assert.notEqual(cleared.lastRecord, null);
  cleared.clear();
  assert.equal(cleared.lastRecord, null);

  const div = run('2+3=');
  assert.notEqual(div.lastRecord, null);
  div.setOperator('÷');
  div.inputDigit('0');
  div.equals();
  assert.equal(div.isError, true);
  assert.equal(div.lastRecord, null);

  const ov = run('2+3=');
  ov.loadValue({ n: 10n ** 29n, d: 1n });
  ov.setOperator('×');
  ov.loadValue({ n: 10n ** 15n, d: 1n });
  ov.equals();
  assert.equal(ov.isError, true);
  assert.equal(ov.display, ERRORS.OVERFLOW);
  assert.equal(ov.lastRecord, null);

  const errStart = run('5÷0=');
  errStart.loadValue({ n: 5n, d: 1n });
  assert.equal(errStart.equals(), undefined);
  assert.deepEqual(errStart.lastRecord.value, { n: '5', d: '1' });
});

// ---------------------------------------------------------------------------
// snapshot / restore（B2）与 JSON 有理数导出
// ---------------------------------------------------------------------------

test('toJSONRational 与 fromJSONRational', () => {
  assert.deepEqual(toJSONRational({ n: -6n, d: 4n }), { n: '-6', d: '4' });
  assert.equal(toJSONRational(null), null);
  assert.deepEqual(fromJSONRational({ n: '-6', d: '4' }), { n: -3n, d: 2n });
  assert.deepEqual(fromJSONRational({ n: '0', d: '5' }), { n: 0n, d: 1n });
  assert.deepEqual(fromJSONRational({ n: '7', d: '1' }), { n: 7n, d: 1n });
  assert.equal(fromJSONRational({ n: 1, d: '2' }), null);
  assert.equal(fromJSONRational({ n: '1', d: 2 }), null);
  assert.equal(fromJSONRational({ n: '1.5', d: '1' }), null);
  assert.equal(fromJSONRational({ n: '1', d: '1.5' }), null);
  assert.equal(fromJSONRational({ n: '1', d: '0' }), null);
  assert.equal(fromJSONRational({ n: '1', d: '00' }), null);
  assert.equal(fromJSONRational({ n: '1', d: '-2' }), null);
  assert.equal(fromJSONRational({ n: '', d: '1' }), null);
  assert.equal(fromJSONRational(null), null);
  assert.equal(fromJSONRational([]), null);
  assert.equal(fromJSONRational('x'), null);
  assert.equal(fromJSONRational(undefined), null);
});

test('snapshot/restore：进行中的算式、记忆、格式选项往返', () => {
  const calc = run('12+');
  calc.setFormatOptions({ useGrouping: true, decimals: 3, rounding: 'half-even' });
  calc.memoryStore();
  calc.inputDigit('3');
  calc.inputDigit('4');
  const snap = calc.snapshot();
  assert.equal(snap.version, 1);
  assert.deepEqual(snap.memory, { n: '12', d: '1' });
  assert.deepEqual(snap.formatOptions, { useGrouping: true, decimals: 3, rounding: 'half-even' });
  assert.equal(snap.state.entry, '34');
  assert.equal(snap.state.pendingOp, '+');
  assert.deepEqual(snap.state.accumulator, { n: '12', d: '1' });

  // 可 JSON 序列化（BigInt 全部为字符串）
  const json = JSON.parse(JSON.stringify(snap));
  assert.deepEqual(json, snap);

  const other = new Calculator();
  other.inputDigit('9');
  other.memoryStore();
  assert.equal(other.restore(json), true);
  assert.equal(other.display, '34');
  assert.equal(other.expression, '12.000 + 34');
  assert.deepEqual(other.formatOptions, { useGrouping: true, decimals: 3, rounding: 'half-even' });
  assert.deepEqual(other.memory, { n: 12n, d: 1n });
  assert.equal(other.hasMemory, true);
  assert.equal(other.lastRecord, null);
  other.equals();
  assert.equal(other.display, '46.000');
  assert.equal(other.expression, '12.000 + 34.000 =');
});

test('snapshot/restore：已求值、内部操作数与错误态往返', () => {
  // 刚求值、带重复等号状态
  const evaluated = run('2+3=');
  const s1 = evaluated.snapshot();
  const c1 = new Calculator();
  assert.equal(c1.restore(s1), true);
  assert.equal(c1.display, '5');
  assert.equal(c1.expression, '2 + 3 =');
  c1.equals();
  assert.equal(c1.display, '8');
  assert.equal(c1.expression, '5 + 3 =');

  // 恢复格式选项（覆盖目标计算器原有设置）
  const c2 = new Calculator();
  c2.setFormatOptions({ useGrouping: true, decimals: 2 });
  assert.equal(c2.restore(s1), true);
  assert.deepEqual(c2.formatOptions, { useGrouping: false, decimals: null, rounding: 'half-up' });
  assert.equal(c2.display, '5');

  // 内部操作数（如百分号/一元运算结果）
  const op = run('5+');
  op.loadValue({ n: 9n, d: 4n });
  const c3 = new Calculator();
  assert.equal(c3.restore(JSON.parse(JSON.stringify(op.snapshot()))), true);
  assert.equal(c3.display, '2.25');
  assert.equal(c3.expression, '5 + 2.25');
  c3.inputDigit('2'); // 输入数字替换恢复的操作数
  assert.equal(c3.expression, '5 + 2');
  c3.equals();
  assert.equal(c3.display, '7');

  // 错误态与 memory 覆盖
  const err = run('5÷0=');
  const c4 = new Calculator();
  c4.inputDigit('9');
  c4.memoryStore();
  assert.equal(c4.restore(err.snapshot()), true);
  assert.equal(c4.isError, true);
  assert.equal(c4.display, ERRORS.DIV_ZERO);
  assert.equal(c4.expression, '');
  assert.equal(c4.hasMemory, false);
  assert.equal(c4.memory, null);

  // 带 memory 的错误态快照
  const errMem = run('12+');
  errMem.memoryStore();
  errMem.setOperator('÷');
  errMem.inputDigit('0');
  errMem.equals();
  const c5 = new Calculator();
  assert.equal(c5.restore(errMem.snapshot()), true);
  assert.equal(c5.isError, true);
  assert.deepEqual(c5.memory, { n: 12n, d: 1n });
  c5.inputDigit('4');
  assert.equal(c5.error, null);
  assert.equal(c5.display, '4');
  assert.deepEqual(c5.memory, { n: 12n, d: 1n });
});

test('restore：严格校验非法快照且不改变当前状态', () => {
  const calc = run('7+8');
  const before = calc.snapshot();
  const valid = run('12+').snapshot();

  const cases = [
    null,
    undefined,
    42,
    'snap',
    [],
    {},
    { ...valid, version: 2 },
    { ...valid, version: '1' },
    { ...valid, state: null },
    { ...valid, state: [] },
  ];

  const clones = [];
  const mutate = (fn) => {
    const s = JSON.parse(JSON.stringify(valid));
    fn(s);
    clones.push(s);
  };
  mutate((s) => delete s.state);
  mutate((s) => (s.state.entry = 5));
  mutate((s) => (s.state.entry = '12abc'));
  mutate((s) => (s.state.entry = '.5'));
  mutate((s) => (s.state.entryNegative = 'false'));
  mutate((s) => (s.state.justEvaluated = 1));
  mutate((s) => (s.state.pendingOp = '%'));
  mutate((s) => (s.state.lastOp = '^'));
  mutate((s) => (s.state.accumulator = { n: 12, d: '1' }));
  mutate((s) => (s.state.accumulator = { n: '12', d: '0' }));
  mutate((s) => (s.state.accumulator = { n: '1.5', d: '1' }));
  mutate((s) => (s.state.accumulator = { n: '12', d: '-1' }));
  mutate((s) => (s.state.accumulator = '12'));
  mutate((s) => (s.state.operand = { n: '1' }));
  mutate((s) => (s.state.lastOperand = 'oops'));
  mutate((s) => (s.state.equalsParts = { left: { n: '1', d: '1' }, op: '+', right: null }));
  mutate((s) => (s.state.equalsParts = { left: { n: '1', d: '1' }, op: null, right: { n: '2', d: '1' } }));
  mutate((s) => (s.state.equalsParts = { left: null, op: null, right: null }));
  mutate((s) => (s.state.equalsParts = []));
  mutate((s) => (s.state.error = 'boom'));
  mutate((s) => delete s.state.operand);
  mutate((s) => (s.memory = { n: '1', d: '0' }));
  mutate((s) => (s.memory = { n: 'abc', d: '1' }));
  mutate((s) => (s.memory = '5'));
  mutate((s) => delete s.memory);
  mutate((s) => (s.formatOptions = null));
  mutate((s) => (s.formatOptions.useGrouping = 'true'));
  mutate((s) => (s.formatOptions.decimals = 13));
  mutate((s) => (s.formatOptions.decimals = '2'));
  mutate((s) => (s.formatOptions.decimals = -1));
  mutate((s) => (s.formatOptions.rounding = 'nearest'));
  mutate((s) => delete s.formatOptions.rounding);

  for (const bad of cases.concat(clones)) {
    assert.equal(calc.restore(bad), false);
    assert.deepEqual(calc.snapshot(), before);
  }

  // 合法的 'auto' 小数选项可被恢复
  const auto = JSON.parse(JSON.stringify(valid));
  auto.formatOptions.decimals = 'auto';
  assert.equal(calc.restore(auto), true);
  assert.equal(calc.formatOptions.decimals, 'auto');
});

test('snapshot 返回独立副本，后续操作不影响已有快照', () => {
  const calc = run('2+3=');
  calc.setFormatOptions({ decimals: 2 });
  const snap = calc.snapshot();
  calc.setFormatOptions({ decimals: 0, useGrouping: true });
  calc.inputDigit('9');
  assert.deepEqual(snap.formatOptions, { useGrouping: false, decimals: 2, rounding: 'half-up' });
  assert.equal(snap.state.entry, null);
  assert.equal(snap.state.justEvaluated, true);
  // 修改快照不影响计算器
  snap.state.entry = '999';
  assert.equal(calc.display, '9');
});

test('percent：连续运算、负数与小数', () => {
  expectDisplay('100+200×10%=', '30', '300 × 0.1 =');
  expectDisplay('200×12.5%=', '25', '200 × 0.125 =');
  expectDisplay('50±%', '-0.5', '');
  expectDisplay('200+10%+5=', '225', '220 + 5 =');
  expectDisplay('12.5%=', '0.125', '0.125 =');
});

test('copyText：一元与百分号操作数、等待第二操作数', () => {
  const calc = run('5+9√');
  assert.equal(calc.display, '3');
  assert.equal(calc.expression, '5 + 3');
  calc.setFormatOptions({ useGrouping: true, decimals: 2, rounding: 'up' });
  assert.equal(calc.display, '3.00');
  assert.equal(calc.copyText, '3.00');
  assert.equal(calc.expression, '5.00 + 3.00');
  calc.equals();
  assert.equal(calc.display, '8.00');
  assert.equal(calc.copyText, '8.00');

  const p = run('200+10%');
  p.setFormatOptions({ useGrouping: true, decimals: 1, rounding: 'up' });
  assert.equal(p.display, '20.0');
  assert.equal(p.copyText, '20.0');
  assert.equal(p.expression, '200.0 + 20.0');
  p.inputDigit('7');
  assert.equal(p.copyText, '7');

  const waiting = run('5+');
  assert.equal(waiting.copyText, '5');
});
