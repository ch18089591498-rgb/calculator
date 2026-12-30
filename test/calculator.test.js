'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Calculator, formatRational, ERRORS } = require('../src/core/calculator.js');

/** 把按键序列喂给计算器；字符含义与界面按键一致。 */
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
  expectDisplay('2+3=⌫', '5', '2 + 3 =');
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
