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
  /** 平方根近似值保留的小数位数。 */
  const SQRT_DECIMALS = 18;

  const ERRORS = Object.freeze({
    DIV_ZERO: '除数不能为零',
    OVERFLOW: '数值溢出',
    INVALID_INPUT: '无效输入',
  });

  const ROUNDING_MODES = Object.freeze(['half-up', 'half-even', 'up', 'down']);
  const DEFAULT_FORMAT_OPTIONS = Object.freeze({
    useGrouping: false,
    decimals: null,
    rounding: 'half-up',
  });

  const OPERATORS = Object.freeze(['+', '-', '×', '÷']);
  const OP_TEXT = Object.freeze({ '+': '+', '-': '−', '×': '×', '÷': '÷' });
  const ZERO = Object.freeze({ n: 0n, d: 1n });
  const HUNDRED = Object.freeze({ n: 100n, d: 1n });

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

  function negate(a) {
    return a.n === 0n ? ZERO : { n: -a.n, d: a.d };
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

  /** 有理数的 JSON 表示：所有 BigInt 转成十进制字符串。 */
  function toJSONRational(value) {
    if (!value || typeof value.n !== 'bigint' || typeof value.d !== 'bigint') return null;
    return { n: value.n.toString(), d: value.d.toString() };
  }

  /** 从 JSON 表示还原有理数；只接受字符串 n/d，且 d 为正整数；无效输入返回 null。 */
  function fromJSONRational(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const { n, d } = obj;
    if (typeof n !== 'string' || typeof d !== 'string') return null;
    if (!/^-?\d+$/.test(n) || !/^\d+$/.test(d)) return null;
    try {
      const num = BigInt(n);
      const den = BigInt(d);
      if (den <= 0n) return null;
      return rational(num, den);
    } catch (_err) {
      return null;
    }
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

  /** 按舍入模式对非负有理数 num/den 取整；up=远离零，down=趋向零。 */
  function roundDiv(num, den, mode) {
    const q = num / den;
    const r = num % den;
    if (r === 0n) return q;
    switch (mode) {
      case 'half-even': {
        const twice = r * 2n;
        if (twice > den) return q + 1n;
        if (twice < den) return q;
        return q % 2n === 1n ? q + 1n : q;
      }
      case 'up':
        return q + 1n;
      case 'down':
        return q;
      case 'half-up':
      default:
        return roundHalfUp(num, den);
    }
  }

  /** 校验并规范化格式选项；无效字段忽略并回退到默认值。 */
  function normalizeFormatOptions(options) {
    const result = {
      useGrouping: DEFAULT_FORMAT_OPTIONS.useGrouping,
      decimals: DEFAULT_FORMAT_OPTIONS.decimals,
      rounding: DEFAULT_FORMAT_OPTIONS.rounding,
    };
    if (!options || typeof options !== 'object') return result;
    if (typeof options.useGrouping === 'boolean') result.useGrouping = options.useGrouping;
    if (isValidDecimals(options.decimals)) result.decimals = options.decimals;
    if (ROUNDING_MODES.includes(options.rounding)) result.rounding = options.rounding;
    return result;
  }

  function isValidDecimals(value) {
    return value === null || value === 'auto' || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 12);
  }

  /** 整数部分每 3 位加千分位逗号。 */
  function groupInteger(intPart) {
    return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function formatFixed(n, d, negative, decimals, rounding, useGrouping) {
    const unit = pow10(decimals);
    const q = roundDiv(n * unit, d, rounding);
    let intPart = (q / unit).toString();
    if (useGrouping) intPart = groupInteger(intPart);
    const fracPart = (q % unit).toString().padStart(decimals, '0');
    const sign = negative ? '-' : '';
    return sign + intPart + (decimals > 0 ? '.' + fracPart : '');
  }

  /**
   * 按显示规则格式化有理数：
   * - 0 -> "0"（固定小数位时为 "0.00…"）
   * - 1e-9 <= |x| < 1e15：定点表示；decimals=null/'auto' 时最多 FIXED_DECIMALS 位小数并去尾零，
   *   decimals=0..12 时固定显示该位数；可选千分位分组
   * - |x| >= 1e15 或 0 < |x| < 1e-9：科学计数法，最多 SCI_SIG_DIGITS 位有效数字，不分组
   */
  function formatRational(value, options) {
    const opts = normalizeFormatOptions(options);
    if (!value || value.n === 0n) {
      if (typeof opts.decimals === 'number' && opts.decimals > 0) {
        return '0.' + '0'.repeat(opts.decimals);
      }
      return '0';
    }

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
      let q = roundDiv(num, den, opts.rounding);
      if (q >= pow10(SCI_SIG_DIGITS)) {
        q /= 10n;
        exp += 1;
      }
      const digits = q.toString().padStart(SCI_SIG_DIGITS, '0');
      const frac = digits.slice(1).replace(/0+$/, '');
      const mantissa = frac ? digits[0] + '.' + frac : digits[0];
      return sign + mantissa + (exp >= 0 ? 'E+' + exp : 'E' + exp);
    }

    if (typeof opts.decimals === 'number') {
      return formatFixed(n, d, negative, opts.decimals, opts.rounding, opts.useGrouping);
    }

    const unit = pow10(FIXED_DECIMALS);
    const q = roundDiv(n * unit, d, opts.rounding);
    let intPart = (q / unit).toString();
    if (opts.useGrouping) intPart = groupInteger(intPart);
    const fracPart = (q % unit).toString().padStart(FIXED_DECIMALS, '0').replace(/0+$/, '');
    return sign + (fracPart ? intPart + '.' + fracPart : intPart);
  }

  /** 整数平方根（向下取整）。 */
  function isqrt(n) {
    if (n < 2n) return n;
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for (;;) {
      const y = (x + n / x) >> 1n;
      if (y >= x) return x;
      x = y;
    }
  }

  function isPerfectSquare(n) {
    const r = isqrt(n);
    return r * r === n;
  }

  function formatEntryDisplay(entry, negative, useGrouping) {
    const sign = negative ? '-' : '';
    if (!useGrouping) return sign + entry;
    const dot = entry.indexOf('.');
    const intPart = dot === -1 ? entry : entry.slice(0, dot);
    const rest = dot === -1 ? '' : entry.slice(dot);
    return sign + groupInteger(intPart) + rest;
  }

  // ---------------------------------------------------------------------------
  // 计算器状态机（参照 Windows 标准计算器的运算语义）
  // ---------------------------------------------------------------------------

  class Calculator {
    constructor() {
      this._memory = null;
      this._formatOptions = { ...DEFAULT_FORMAT_OPTIONS };
      this.clear();
    }

    /** C：清空全部计算状态（保留记忆与格式选项）。 */
    clear() {
      this.error = null;
      this.entry = '0';
      this.entryNegative = false;
      this.operand = null;
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsParts = null;
      this.lastRecord = null;
    }

    get isError() {
      return this.error !== null;
    }

    get hasMemory() {
      return this._memory !== null;
    }

    get memory() {
      return this._memory === null ? null : { n: this._memory.n, d: this._memory.d };
    }

    get formatOptions() {
      return { ...this._formatOptions };
    }

    get entryText() {
      return (this.entryNegative ? '-' : '') + this.entry;
    }

    /** 主显示区文本。 */
    get display() {
      if (this.error) return this.error;
      if (this.entry !== null) {
        return formatEntryDisplay(this.entry, this.entryNegative, this._formatOptions.useGrouping);
      }
      if (this.operand !== null) return formatRational(this.operand, this._formatOptions);
      if (this.accumulator !== null) return formatRational(this.accumulator, this._formatOptions);
      return '0';
    }

    get expression() {
      if (this.error) return '';
      if (this.justEvaluated && this.equalsParts) return this._formatEqualsParts(this.equalsParts);
      if (this.pendingOp !== null) {
        const left = formatRational(this.accumulator || ZERO, this._formatOptions);
        const op = OP_TEXT[this.pendingOp];
        if (this.entry !== null) {
          const right = formatEntryDisplay(this.entry, this.entryNegative, this._formatOptions.useGrouping);
          return `${left} ${op} ${right}`;
        }
        if (this.operand !== null) {
          return `${left} ${op} ${formatRational(this.operand, this._formatOptions)}`;
        }
        return `${left} ${op}`;
      }
      return '';
    }

    /** 供复制/粘贴使用的纯文本：永不分组；错误态返回空串。 */
    get copyText() {
      if (this.error) return '';
      if (this.entry !== null) return this.entryText;
      const value = this.operand !== null ? this.operand : this.accumulator;
      if (value === null) return '0';
      return formatRational(value, { ...this._formatOptions, useGrouping: false });
    }

    _formatEqualsParts(parts) {
      const fmt = (v) => formatRational(v, this._formatOptions);
      if (parts.op === null) return `${fmt(parts.left)} =`;
      return `${fmt(parts.left)} ${OP_TEXT[parts.op]} ${fmt(parts.right)} =`;
    }

    /** 合并并校验格式选项；无效字段忽略、保持原值。返回规范化选项的浅拷贝。 */
    setFormatOptions(partial) {
      if (partial && typeof partial === 'object') {
        if (typeof partial.useGrouping === 'boolean') {
          this._formatOptions.useGrouping = partial.useGrouping;
        }
        if (isValidDecimals(partial.decimals)) {
          this._formatOptions.decimals = partial.decimals;
        }
        if (ROUNDING_MODES.includes(partial.rounding)) {
          this._formatOptions.rounding = partial.rounding;
        }
      }
      return this.formatOptions;
    }

    /** 当前正在编辑或已经显示的数值。 */
    currentValue() {
      if (this.entry !== null) return parseEntry(this.entry, this.entryNegative);
      if (this.operand !== null) return this.operand;
      return this.accumulator || ZERO;
    }

    /** 放弃当前算式，为一次全新的输入做准备（保留 error 处理由调用方负责）。 */
    _resetCalculation() {
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsParts = null;
      this.entry = null;
      this.entryNegative = false;
      this.operand = null;
    }

    _fail(message) {
      this.error = message;
      this.entry = null;
      this.entryNegative = false;
      this.operand = null;
      this.accumulator = null;
      this.pendingOp = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = false;
      this.equalsParts = null;
      this.lastRecord = null;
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
        // 替换非键盘输入的内部操作数/结果，保留 pendingOp 与 accumulator
        this.operand = null;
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
        this.operand = null;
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

      // 刚按过运算符、还没有输入第二个数：替换运算符
      if (this.pendingOp !== null && this.entry === null && this.operand === null) {
        this.pendingOp = op;
        this.equalsParts = null;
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
      this.operand = null;
      this.justEvaluated = false;
      this.lastOp = null;
      this.lastOperand = null;
      this.equalsParts = null;
    }

    /** = ：求值；刚按过运算符时以第一个数作为第二个数；连续按 = 重复上一次运算。 */
    equals() {
      if (this.error) return;

      if (this.pendingOp !== null) {
        const left = this.accumulator || ZERO;
        const hasRight = this.entry !== null || this.operand !== null;
        const right = hasRight ? this.currentValue() : left;
        const op = this.pendingOp;
        const result = this._compute(left, op, right);
        if (result === null) return;

        this.accumulator = result;
        this.entry = null;
        this.entryNegative = false;
        this.operand = null;
        this.pendingOp = null;
        this.lastOp = op;
        this.lastOperand = right;
        this.justEvaluated = true;
        this.equalsParts = { left, op, right };
        this._recordResult(result);
        return;
      }

      if (this.justEvaluated && this.lastOp !== null) {
        const left = this.accumulator || ZERO;
        const result = this._compute(left, this.lastOp, this.lastOperand);
        if (result === null) return;

        this.accumulator = result;
        this.equalsParts = { left, op: this.lastOp, right: this.lastOperand };
        this._recordResult(result);
        return;
      }

      // 没有待执行的运算：把当前数作为结果（如 "7 ="）
      const operand = this.currentValue();
      this.accumulator = operand;
      this.entry = null;
      this.entryNegative = false;
      this.operand = null;
      this.lastOp = null;
      this.lastOperand = null;
      this.justEvaluated = true;
      this.equalsParts = { left: operand, op: null, right: null };
      this._recordResult(operand);
    }

    _recordResult(value) {
      this.lastRecord = {
        expression: this.expression,
        result: this.display,
        value: toJSONRational(value),
      };
    }

    /** ±：切换当前输入/内部操作数/等待输入的操作数/计算结果的符号。 */
    toggleSign() {
      if (this.error) return;

      if (this.entry !== null) {
        this.entryNegative = !this.entryNegative;
        return;
      }
      if (this.operand !== null) {
        this.operand = negate(this.operand);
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
        this.accumulator = negate(this.accumulator);
        this.lastOp = null;
        this.lastOperand = null;
        this.equalsParts = null;
      }
    }

    /** ⌫：输入时删除最后一个字符；刚算出结果时把它转成可编辑数字再删除一位。 */
    backspace() {
      if (this.error) return;
      if (this.entry === null) {
        if (this.justEvaluated && this.pendingOp === null && this.accumulator) {
          const text = formatRational(this.accumulator, {
            useGrouping: false,
            decimals: null,
            rounding: 'half-up',
          });
          if (text.includes('E')) return;
          const negative = text.startsWith('-');
          this.entry = negative ? text.slice(1) : text;
          this.entryNegative = negative;
          this.accumulator = null;
          this.operand = null;
          this.pendingOp = null;
          this.lastOp = null;
          this.lastOperand = null;
          this.justEvaluated = false;
          this.equalsParts = null;
        } else {
          return;
        }
      }

      const next = this.entry.slice(0, -1);
      if (next === '') {
        this.entry = '0';
        this.entryNegative = false;
      } else {
        this.entry = next;
        if (next === '0') this.entryNegative = false;
      }
    }

    /** %：按当前待执行运算符计算百分比。 */
    percent() {
      if (this.error) return;
      if (this.pendingOp !== null && this.entry === null && this.operand === null) return;

      const v = this.currentValue();
      const hundredth = { n: 1n, d: 100n };
      let result;
      if (this.pendingOp === '+' || this.pendingOp === '-') {
        result = mul(mul(this.accumulator || ZERO, v), hundredth);
      } else {
        result = mul(v, hundredth);
      }
      if (isOverflow(result)) {
        this._fail(ERRORS.OVERFLOW);
        return;
      }

      if (this.pendingOp !== null) {
        this.operand = result;
        this.entry = null;
        this.entryNegative = false;
        return;
      }
      this.accumulator = result;
      this.operand = null;
      this.entry = null;
      this.entryNegative = false;
      this.justEvaluated = true;
      this.lastOp = null;
      this.lastOperand = null;
      this.equalsParts = null;
    }

    // ---- 记忆键 ----

    memoryStore() {
      if (this.error) return;
      this._memory = this.currentValue();
    }

    memoryClear() {
      this._memory = null;
    }

    memoryRecall() {
      if (this.error || this._memory === null) return;
      this.loadValue(this._memory);
    }

    memoryAdd() {
      this._memoryAccumulate(false);
    }

    memorySubtract() {
      this._memoryAccumulate(true);
    }

    _memoryAccumulate(subtract) {
      if (this.error) return;
      const v = this.currentValue();
      let next;
      if (this._memory === null) {
        next = subtract ? negate(v) : v;
      } else {
        next = subtract ? sub(this._memory, v) : add(this._memory, v);
      }
      if (isOverflow(next)) {
        this._fail(ERRORS.OVERFLOW);
        return;
      }
      this._memory = next;
    }

    // ---- 一元运算 ----

    _applyUnary(fn) {
      if (this.error) return;
      if (this.pendingOp !== null && this.entry === null && this.operand === null) return;
      const v = this.currentValue();
      const result = fn(v);
      if (result === null) return;
      if (isOverflow(result)) {
        this._fail(ERRORS.OVERFLOW);
        return;
      }

      if (this.pendingOp !== null) {
        this.operand = result;
        this.entry = null;
        this.entryNegative = false;
        return;
      }
      this.accumulator = result;
      this.operand = null;
      this.entry = null;
      this.entryNegative = false;
      this.justEvaluated = true;
      this.lastOp = null;
      this.lastOperand = null;
      this.equalsParts = null;
    }

    square() {
      this._applyUnary((v) => mul(v, v));
    }

    squareRoot() {
      this._applyUnary((v) => {
        if (v.n < 0n) {
          this._fail(ERRORS.INVALID_INPUT);
          return null;
        }
        if (v.n === 0n) return ZERO;
        if (isPerfectSquare(v.n) && isPerfectSquare(v.d)) {
          return rational(isqrt(v.n), isqrt(v.d));
        }
        const scale = pow10(SQRT_DECIMALS);
        const scaled = v.n * scale * scale;
        let x = isqrt(scaled / v.d);
        const twice = 2n * x + 1n;
        if (4n * scaled >= v.d * twice * twice) x += 1n;
        return rational(x, scale);
      });
    }

    reciprocal() {
      this._applyUnary((v) => {
        if (v.n === 0n) {
          this._fail(ERRORS.DIV_ZERO);
          return null;
        }
        return rational(v.d, v.n);
      });
    }

    // ---- 载入值 / 粘贴 ----

    /** 把有理数载入为当前操作数（供 MR、历史记录复用、paste 使用）。 */
    loadValue(value) {
      if (!value || typeof value.n !== 'bigint' || typeof value.d !== 'bigint' || value.d <= 0n) {
        return false;
      }
      let v;
      try {
        v = rational(value.n, value.d);
      } catch (_err) {
        return false;
      }
      if (isOverflow(v)) {
        this._fail(ERRORS.OVERFLOW);
        return false;
      }
      if (this.error) this.clear();
      if (this.justEvaluated && this.pendingOp === null) this._resetCalculation();
      this.operand = v;
      this.entry = null;
      this.entryNegative = false;
      return true;
    }

    /** 粘贴数字或算式；语法非法时返回 false 且不修改状态。 */
    paste(text) {
      if (typeof text !== 'string') return false;
      const cleaned = cleanPasteText(text);
      if (!cleaned) return false;

      const literal = parseNumberText(cleaned, true);
      if (literal !== null) {
        if (literal.overflow) {
          this._fail(ERRORS.OVERFLOW);
          return true;
        }
        this.loadValue(literal.value);
        return true;
      }

      const tokens = parsePasteExpression(cleaned);
      if (tokens === null) return false;

      this.clear();
      const first = tokens[0];
      if (first.overflow) {
        this._fail(ERRORS.OVERFLOW);
        return true;
      }
      this.loadValue(first.value);
      if (this.error) return true;

      for (let i = 1; i < tokens.length; i += 2) {
        this.setOperator(tokens[i]);
        if (this.error) return true;
        const term = tokens[i + 1];
        if (term.overflow) {
          this._fail(ERRORS.OVERFLOW);
          return true;
        }
        this.loadValue(term.value);
        if (this.error) return true;
      }
      this.equals();
      return true;
    }

    /** 导出可 JSON 序列化的完整状态快照。 */
    snapshot() {
      return {
        version: 1,
        state: {
          entry: this.entry,
          entryNegative: this.entryNegative,
          operand: this.operand ? toJSONRational(this.operand) : null,
          accumulator: this.accumulator ? toJSONRational(this.accumulator) : null,
          pendingOp: this.pendingOp,
          lastOp: this.lastOp,
          lastOperand: this.lastOperand ? toJSONRational(this.lastOperand) : null,
          justEvaluated: this.justEvaluated,
          equalsParts: this.equalsParts
            ? {
                left: toJSONRational(this.equalsParts.left),
                op: this.equalsParts.op,
                right: this.equalsParts.right ? toJSONRational(this.equalsParts.right) : null,
              }
            : null,
          error: this.error,
        },
        memory: this._memory ? toJSONRational(this._memory) : null,
        formatOptions: { ...this._formatOptions },
      };
    }

    /** 严格校验并恢复快照；任何不合法返回 false 且不改变当前状态。 */
    restore(snapshot) {
      const parsed = parseSnapshot(snapshot);
      if (parsed === null) return false;
      this.error = parsed.error;
      this.entry = parsed.entry;
      this.entryNegative = parsed.entryNegative;
      this.operand = parsed.operand;
      this.accumulator = parsed.accumulator;
      this.pendingOp = parsed.pendingOp;
      this.lastOp = parsed.lastOp;
      this.lastOperand = parsed.lastOperand;
      this.justEvaluated = parsed.justEvaluated;
      this.equalsParts = parsed.equalsParts;
      this._memory = parsed.memory;
      this._formatOptions = parsed.formatOptions;
      this.lastRecord = null;
      return true;
    }
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function parseNullableRational(obj) {
    if (obj === null) return { ok: true, value: null };
    const value = fromJSONRational(obj);
    return value === null ? { ok: false, value: null } : { ok: true, value };
  }

  function parseSnapshot(snapshot) {
    try {
      if (!isPlainObject(snapshot) || snapshot.version !== 1) return null;
      const s = snapshot.state;
      if (!isPlainObject(s)) return null;
      if (typeof s.entryNegative !== 'boolean' || typeof s.justEvaluated !== 'boolean') return null;
      if (s.entry !== null && (typeof s.entry !== 'string' || !/^\d+\.?\d*$/.test(s.entry))) {
        return null;
      }
      if (s.pendingOp !== null && !OPERATORS.includes(s.pendingOp)) return null;
      if (s.lastOp !== null && !OPERATORS.includes(s.lastOp)) return null;
      if (s.error !== null && !Object.values(ERRORS).includes(s.error)) return null;

      const operand = parseNullableRational(s.operand);
      const accumulator = parseNullableRational(s.accumulator);
      const lastOperand = parseNullableRational(s.lastOperand);
      if (!operand.ok || !accumulator.ok || !lastOperand.ok) return null;

      let equalsParts = null;
      if (s.equalsParts !== null) {
        const ep = s.equalsParts;
        if (!isPlainObject(ep)) return null;
        const left = fromJSONRational(ep.left);
        if (left === null) return null;
        if (ep.op !== null && !OPERATORS.includes(ep.op)) return null;
        if (ep.op === null) {
          if (ep.right !== null) return null;
          equalsParts = { left, op: null, right: null };
        } else {
          const right = fromJSONRational(ep.right);
          if (right === null) return null;
          equalsParts = { left, op: ep.op, right };
        }
      }

      const memory = parseNullableRational(snapshot.memory);
      if (!memory.ok) return null;

      const fo = snapshot.formatOptions;
      if (!isPlainObject(fo)) return null;
      if (
        typeof fo.useGrouping !== 'boolean' ||
        !isValidDecimals(fo.decimals) ||
        !ROUNDING_MODES.includes(fo.rounding)
      ) {
        return null;
      }

      return {
        error: s.error,
        entry: s.entry,
        entryNegative: s.entryNegative,
        operand: operand.value,
        accumulator: accumulator.value,
        pendingOp: s.pendingOp,
        lastOp: s.lastOp,
        lastOperand: lastOperand.value,
        justEvaluated: s.justEvaluated,
        equalsParts,
        memory: memory.value,
        formatOptions: {
          useGrouping: fo.useGrouping,
          decimals: fo.decimals,
          rounding: fo.rounding,
        },
      };
    } catch (_err) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // 粘贴文本解析
  // ---------------------------------------------------------------------------

  const NUMBER_TOKEN_SRC = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d*)?(?:[eE][+-]?\\d+)?';
  const SIGNED_NUMBER_RE = new RegExp('^[+-]?' + NUMBER_TOKEN_SRC + '$');
  const UNSIGNED_NUMBER_RE = new RegExp('^' + NUMBER_TOKEN_SRC + '$');
  const SIGNED_NUMBER_PREFIX_RE = new RegExp('^[+-]?' + NUMBER_TOKEN_SRC);
  const UNSIGNED_NUMBER_PREFIX_RE = new RegExp('^' + NUMBER_TOKEN_SRC);

  /** 全角/运算符规范化并去掉运算符两侧空白（不破坏科学计数法）。 */
  function cleanPasteText(text) {
    const normalized = text
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/．/g, '.')
      .replace(/，/g, ',')
      .replace(/＋/g, '+')
      .replace(/[－−–]/g, '-')
      .replace(/\u3000/g, ' ')
      .replace(/\*/g, '×')
      .replace(/\//g, '÷')
      .trim();

    const isOp = (c) => c === '+' || c === '-' || c === '×' || c === '÷' || c === '=';
    let out = '';
    let i = 0;
    while (i < normalized.length) {
      const ch = normalized[i];
      if (/\s/.test(ch)) {
        let j = i;
        while (j < normalized.length && /\s/.test(normalized[j])) j++;
        const prev = out.length ? out[out.length - 1] : '';
        const next = j < normalized.length ? normalized[j] : '';
        if (prev && next) {
          const expSign =
            (next === '+' || next === '-') &&
            /[eE]/.test(prev) &&
            out.length >= 2 &&
            /[0-9.]/.test(out[out.length - 2]);
          if (expSign || !(isOp(prev) || isOp(next))) {
            out += ' ';
          }
        }
        i = j;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }

  /** 解析数字字面量；语法非法返回 null，否则返回 { value } 或 { overflow: true }。 */
  function parseNumberText(str, allowSign) {
    const re = allowSign ? SIGNED_NUMBER_RE : UNSIGNED_NUMBER_RE;
    if (!re.test(str)) return null;

    let s = str;
    let negative = false;
    if (s[0] === '+' || s[0] === '-') {
      negative = s[0] === '-';
      s = s.slice(1);
    }

    let mantissa = s;
    let exp = 0;
    const ePos = s.search(/[eE]/);
    if (ePos !== -1) {
      mantissa = s.slice(0, ePos);
      const expPart = s.slice(ePos + 1);
      const expNegative = expPart[0] === '-';
      const expDigits = expPart.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '');
      if (expDigits.length > 4) {
        exp = expNegative ? -1000 : 1001;
      } else {
        exp = Number(expPart);
      }
    }

    const dot = mantissa.indexOf('.');
    const intRaw = dot === -1 ? mantissa : mantissa.slice(0, dot);
    const frac = dot === -1 ? '' : mantissa.slice(dot + 1);
    const digits = (intRaw.replace(/,/g, '') + frac).replace(/^0+(?=\d)/, '');
    const num = BigInt(digits || '0');
    if (num === 0n) return { value: ZERO };
    if (exp > 1000) return { overflow: true };

    const scale = frac.length - exp;
    const signedNum = negative ? -num : num;
    let value;
    if (scale >= 0) value = rational(signedNum, pow10(scale));
    else value = rational(signedNum * pow10(-scale), 1n);
    if (isOverflow(value)) return { overflow: true };
    return { value };
  }

  /** 解析算式为 [num, op, num, ...]；语法非法返回 null。 */
  function parsePasteExpression(str) {
    const tokens = [];
    const first = SIGNED_NUMBER_PREFIX_RE.exec(str);
    if (!first) return null;
    const firstToken = parseNumberText(first[0], true);
    if (firstToken === null) return null;
    tokens.push(firstToken);
    let pos = first[0].length;

    while (pos < str.length) {
      const ch = str[pos];
      if (ch === '=') {
        if (pos !== str.length - 1) return null;
        pos = str.length;
        break;
      }
      if (!OPERATORS.includes(ch)) return null;
      pos += 1;
      const m = UNSIGNED_NUMBER_PREFIX_RE.exec(str.slice(pos));
      if (!m) return null;
      const token = parseNumberText(m[0], false);
      if (token === null) return null;
      tokens.push(ch, token);
      pos += m[0].length;
    }
    return tokens;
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
    DEFAULT_FORMAT_OPTIONS,
    ROUNDING_MODES,
    toJSONRational,
    fromJSONRational,
  };
});
