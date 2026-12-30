/*
 * 计算器核心：精确有理数运算 + 输入/运算状态机。
 *
 * 不依赖 DOM / Electron，可在浏览器（window.CalculatorCore）与 Node.js（require）中运行。
 * 所有数值以 BigInt 有理数 { n, d } 保存（d > 0，已约分），因此 0.1 + 0.2 = 0.3、
 * 1 ÷ 3 × 3 = 1 都是精确的；只在最终显示时按规则舍入。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CalculatorCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 最多可输入的数字字符数（不含负号和小数点，整数部分的占位 0 不计）。 */
  const MAX_INPUT_DIGITS = 15;
  /** 普通范围结果最多显示的小数位数（四舍五入）。 */
  const FIXED_DECIMALS = 12;
  /** 科学计数法保留的有效数字位数。 */
  const SCI_SIG_DIGITS = 12;
  /** |x| >= 1e15 时使用科学计数法。 */
  const SCI_HIGH_EXP = 15;
  /** 0 < |x| < 1e-9 时使用科学计数法。 */
  const SCI_LOW_EXP = -9;
  /** |x| >= 1e30 时判定为溢出。 */
  const MAX_ABS_EXP = 30;

  const ERRORS = Object.freeze({
    DIV_ZERO: '除数不能为零',
    OVERFLOW: '数值溢出',
  });

  const OPERATORS = Object.freeze(['+', '-', '×', '÷']);
  const OP_TEXT = Object.freeze({ '+': '+', '-': '−', '×': '×', '÷': '÷' });
  const ZERO = Object.freeze({ n: 0n, d: 1n });

  // ---------------------------------------------------------------------------
  // BigInt 有理数
  // ---------------------------------------------------------------------------

  function pow10(k) {
    return 10n ** BigInt(k);
  }

  function absBig(x) {
    return x < 0n ? -x : x;
  }

  function gcd(a, b) {
    let x = absBig(a);
    let y = absBig(b);
    while (y !== 0n) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x;
  }

  /** 构造既约有理数，分母保证为正；0 统一表示为 0/1。 */
  function rational(n, d) {
    let num = n;
    let den = d;
    if (den === 0n) throw new RangeError('分母不能为 0');
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    if (num === 0n) return ZERO;
    const g = gcd(num, den);
    return { n: num / g, d: den / g };
  }

  function add(a, b) {
    return rational(a.n * b.d + b.n * a.d, a.d * b.d);
  }

  function sub(a, b) {
    return rational(a.n * b.d - b.n * a.d, a.d * b.d);
  }

  function mul(a, b) {
    return rational(a.n * b.n, a.d * b.d);
  }

  /** 除以 0 返回 null。 */
  function div(a, b) {
    if (b.n === 0n) return null;
    return rational(a.n * b.d, a.d * b.n);
  }

  function isOverflow(value) {
    return absBig(value.n) >= pow10(MAX_ABS_EXP) * value.d;
  }

  /** 把输入串（如 "12.30"）解析为有理数。 */
  function parseEntry(entry, negative) {
    const dot = entry.indexOf('.');
    const intPart = dot === -1 ? entry : entry.slice(0, dot);
    const fracPart = dot === -1 ? '' : entry.slice(dot + 1);
    const digits = (intPart + fracPart).replace(/^0+(?=\d)/, '');
    let n = BigInt(digits || '0');
    if (negative) n = -n;
    return rational(n, pow10(fracPart.length));
  }

  /** 已输入的有效数字个数（整数部分的前导 0 不计）。 */
  function countEntryDigits(entry) {
    const dot = entry.indexOf('.');
    if (dot === -1) return entry === '0' ? 0 : entry.length;
    const integerDigits = entry.slice(0, dot).replace(/^0+/, '');
    return integerDigits.length + (entry.length - dot - 1);
  }

  /** 对正有理数 n/d 求 floor(log10(n/d))。 */
  function floorLog10(n, d) {
    let e = n.toString().length - d.toString().length;
    if (e >= 0) {
      if (n < d * pow10(e)) e -= 1;
    } else if (n * pow10(-e) < d) {
      e -= 1;
    }
    return e;
  }

  /** 正 BigInt 除法，余数 >= 分母的一半时进位（四舍五入）。 */
  function roundHalfUp(num, den) {
    const q = num / den;
    const r = num % den;
    return r * 2n >= den ? q + 1n : q;
  }

  /**
   * 按显示规则格式化有理数：
   * - 0 -> "0"
   * - 1e-9 <= |x| < 1e15：定点表示，最多 FIXED_DECIMALS 位小数（四舍五入），去掉末尾 0
   * - |x| >= 1e15 或 0 < |x| < 1e-9：科学计数法，最多 SCI_SIG_DIGITS 位有效数字（四舍五入）
   */
  function formatRational(value) {
    if (!value || value.n === 0n) return '0';

    const negative = value.n < 0n;
    const n = absBig(value.n);
    const d = value.d;
    const sign = negative ? '-' : '';
    const exponent = floorLog10(n, d);

    if (exponent >= SCI_HIGH_EXP || exponent < SCI_LOW_EXP) {
      let exp = exponent;
      const shift = SCI_SIG_DIGITS - 1 - exp;
      const num = shift >= 0 ? n * pow10(shift) : n;
      const den = shift >= 0 ? d : d * pow10(-shift);
      let q = roundHalfUp(num, den);
      if (q >= pow10(SCI_SIG_DIGITS)) {
        q /= 10n;
        exp += 1;
      }
      const digits = q.toString().padStart(SCI_SIG_DIGITS, '0');
      const frac = digits.slice(1).replace(/0+$/, '');
      const mantissa = frac ? digits[0] + '.' + frac : digits[0];
      return sign + mantissa + (exp >= 0 ? 'E+' + exp : 'E' + exp);
    }

    const unit = pow10(FIXED_DECIMALS);
    const q = roundHalfUp(n * unit, d);
    const intPart = (q / unit).toString();
    const fracPart = (q % unit).toString().padStart(FIXED_DECIMALS, '0').replace(/0+$/, '');
    return sign + (fracPart ? intPart + '.' + fracPart : intPart);
  }

  // ---------------------------------------------------------------------------
  // 计算器状态机（参照 Windows 标准计算器的运算语义）
  // ---------------------------------------------------------------------------

  class Calculator {
    constructor() {
      this.clear();
    }

    /** C：清空全部状态。 */
    clear() {
      this.error = null;
      this.entry = '0';
      this.entryNegative = false;
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsExpression = '';
    }

    get isError() {
      return this.error !== null;
    }

    get entryText() {
      return (this.entryNegative ? '-' : '') + this.entry;
    }

    /** 主显示区文本。 */
    get display() {
      if (this.error) return this.error;
      if (this.entry !== null) return this.entryText;
      return this.accumulator ? formatRational(this.accumulator) : '0';
    }

    /** 副显示区文本（算式提示），没有可显示的算式时返回空串。 */
    get expression() {
      if (this.error) return '';
      if (this.justEvaluated && this.equalsExpression) return this.equalsExpression;
      if (this.pendingOp !== null) {
        const left = formatRational(this.accumulator || ZERO);
        const op = OP_TEXT[this.pendingOp];
        return this.entry !== null ? `${left} ${op} ${this.entryText}` : `${left} ${op}`;
      }
      return '';
    }

    /** 当前正在编辑或已经显示的数值。 */
    currentValue() {
      if (this.entry !== null) return parseEntry(this.entry, this.entryNegative);
      return this.accumulator || ZERO;
    }

    /** 放弃当前算式，为一次全新的输入做准备（保留 error 处理由调用方负责）。 */
    _resetCalculation() {
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsExpression = '';
      this.entry = null;
      this.entryNegative = false;
    }

    _fail(message) {
      this.error = message;
      this.entry = null;
      this.entryNegative = false;
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsExpression = '';
    }

    /** 执行一次二元运算；除零或溢出时进入错误态并返回 null。 */
    _compute(left, op, right) {
      let result;
      switch (op) {
        case '+':
          result = add(left, right);
          break;
        case '-':
          result = sub(left, right);
          break;
        case '×':
          result = mul(left, right);
          break;
        case '÷':
          if (right.n === 0n) {
            this._fail(ERRORS.DIV_ZERO);
            return null;
          }
          result = div(left, right);
          break;
        default:
          throw new RangeError('未知运算符: ' + op);
      }
      if (isOverflow(result)) {
        this._fail(ERRORS.OVERFLOW);
        return null;
      }
      return result;
    }

    inputDigit(digit) {
      const d = String(digit);
      if (!/^[0-9]$/.test(d)) return;
      if (this.error) this.clear();
      if (this.justEvaluated && this.pendingOp === null) this._resetCalculation();

      if (this.entry === null) {
        this.entry = d;
        this.entryNegative = false;
        return;
      }
      if (countEntryDigits(this.entry) >= MAX_INPUT_DIGITS) return;
      if (this.entry === '0') this.entry = d;
      else this.entry += d;
    }

    inputDecimal() {
      if (this.error) this.clear();
      if (this.justEvaluated && this.pendingOp === null) this._resetCalculation();

      if (this.entry === null) {
        this.entry = '0';
        this.entryNegative = false;
      }
      if (this.entry.includes('.')) return;
      if (countEntryDigits(this.entry) >= MAX_INPUT_DIGITS) return;
      this.entry += '.';
    }

    /** 按下 + − × ÷：连续运算即时求值；连续按运算符只替换运算符。 */
    setOperator(op) {
      if (!OPERATORS.includes(op)) return;
      if (this.error) return;

      // 刚按过运算符、还没输入第二个数：替换运算符
      if (this.pendingOp !== null && this.entry === null) {
        this.pendingOp = op;
        this.equalsExpression = '';
        return;
      }

      const operand = this.currentValue();
      if (this.pendingOp !== null) {
        const result = this._compute(this.accumulator || ZERO, this.pendingOp, operand);
        if (result === null) return;
        this.accumulator = result;
      } else {
        this.accumulator = operand;
      }

      this.pendingOp = op;
      this.entry = null;
      this.entryNegative = false;
      this.justEvaluated = false;
      this.lastOp = null;
      this.lastOperand = null;
      this.equalsExpression = '';
    }

    /** = ：求值；刚按过运算符时以第一个数作为第二个数；连续按 = 重复上一次运算。 */
    equals() {
      if (this.error) return;

      if (this.pendingOp !== null) {
        const left = this.accumulator || ZERO;
        const right = this.entry !== null ? this.currentValue() : left;
        const op = this.pendingOp;
        const result = this._compute(left, op, right);
        if (result === null) return;

        this.equalsExpression = `${formatRational(left)} ${OP_TEXT[op]} ${formatRational(right)} =`;
        this.accumulator = result;
        this.entry = null;
        this.entryNegative = false;
        this.pendingOp = null;
        this.lastOp = op;
        this.lastOperand = right;
        this.justEvaluated = true;
        return;
      }

      if (this.justEvaluated && this.lastOp !== null) {
        const left = this.accumulator || ZERO;
        const result = this._compute(left, this.lastOp, this.lastOperand);
        if (result === null) return;

        this.equalsExpression = `${formatRational(left)} ${OP_TEXT[this.lastOp]} ${formatRational(this.lastOperand)} =`;
        this.accumulator = result;
        return;
      }

      // 没有待执行的运算：把当前数作为结果（如 "7 ="）
      const operand = this.currentValue();
      this.accumulator = operand;
      this.entry = null;
      this.entryNegative = false;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = true;
      this.equalsExpression = `${formatRational(operand)} =`;
    }

    /** ±：切换当前输入/等待输入的操作数/计算结果的符号。 */
    toggleSign() {
      if (this.error) return;

      if (this.entry !== null) {
        this.entryNegative = !this.entryNegative;
        return;
      }
      // 刚按过运算符、等待第二个数：从 -0 开始输入
      if (this.pendingOp !== null) {
        this.entry = '0';
        this.entryNegative = true;
        return;
      }
      // 刚算出结果：对结果取反
      if (this.justEvaluated && this.accumulator) {
        this.accumulator = { n: -this.accumulator.n, d: this.accumulator.d };
        this.lastOp = null;
        this.lastOperand = null;
        this.equalsExpression = '';
      }
    }

    /** ⌫：只在正在输入数字时删除最后一个字符。 */
    backspace() {
      if (this.error) return;
      if (this.entry === null) return;

      const next = this.entry.slice(0, -1);
      if (next === '') {
        this.entry = '0';
        this.entryNegative = false;
      } else {
        this.entry = next;
        if (next === '0') this.entryNegative = false;
      }
    }
  }

  return {
    Calculator,
    formatRational,
    ERRORS,
    MAX_INPUT_DIGITS,
    FIXED_DECIMALS,
    SCI_SIG_DIGITS,
    SCI_HIGH_EXP,
    SCI_LOW_EXP,
    MAX_ABS_EXP,
  };
});
