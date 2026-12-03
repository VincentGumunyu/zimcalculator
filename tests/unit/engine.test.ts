import { describe, expect, it } from 'vitest';
import {
  evaluateExpression,
  formatNumber,
  groupNumberLiteral,
  normalizeExponential,
  tokenize,
  type CalculatorErrorCode,
  type EvaluationResult,
  type EvaluationSuccess,
} from '@/features/calculator/engine';

function success(expression: string): EvaluationSuccess {
  const result = evaluateExpression(expression);
  if (!result.ok) {
    throw new Error(
      `Expected "${expression}" to evaluate but it failed with ${result.code}: ${result.message}`,
    );
  }
  return result;
}

function failure(result: EvaluationResult, code: CalculatorErrorCode): string {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected a failure result.');
  }
  expect(result.code).toBe(code);
  return result.message;
}

describe('evaluateExpression - acceptance cases', () => {
  it('fixes the number pad arithmetic mistake: 2+3x4 is 14, not 20', () => {
    const result = success('2+3×4');
    expect(result.value).toBe(14);
    expect(result.formatted).toBe('14');
    expect(result.canonical).toBe('14');
  });

  it('keeps decimal division exact where the digits allow it: 10/4', () => {
    expect(success('10÷4').formatted).toBe('2.5');
  });

  it('hides binary floating point noise: 0.1+0.2', () => {
    const result = success('0.1+0.2');
    expect(result.value).toBeCloseTo(0.3, 12);
    expect(result.formatted).toBe('0.3');
    // The raw double is not 0.3; the formatting layer is what makes this safe.
    expect(0.1 + 0.2).not.toBe(0.3);
  });

  it('treats an added percentage as a share of the left operand: 200+10%', () => {
    expect(success('200+10%').formatted).toBe('220');
  });

  it('treats a multiplied percentage as a fraction: 200x10%', () => {
    expect(success('200×10%').formatted).toBe('20');
  });

  it('refuses division by zero with a plain-language message', () => {
    const message = failure(evaluateExpression('5÷0'), 'DIVISION_BY_ZERO');
    expect(message).toBe('Cannot divide by zero.');
    // The message must not leak technical detail.
    expect(message).not.toMatch(/infinity|nan|error:|stack/i);
  });
});

describe('evaluateExpression - never throws', () => {
  const hostileInputs = [
    '',
    '   ',
    '+',
    '-',
    '×',
    '÷',
    '%',
    '2+',
    '2++',
    '2**3',
    '1.2.3',
    '..',
    '.',
    'abc',
    'alert(1)',
    'process.exit(1)',
    '__proto__',
    '1e999',
    '9'.repeat(400),
    '2\u0000+2',
    '<script>',
    `${'1+'.repeat(200)}1`,
  ];

  it.each(hostileInputs)('returns a result value rather than throwing for %j', (input) => {
    expect(() => evaluateExpression(input)).not.toThrow();
    const result = evaluateExpression(input);
    expect(typeof result.ok).toBe('boolean');
    if (!result.ok) {
      expect(result.message.length).toBeGreaterThan(0);
      expect(result.message).not.toMatch(/stack|undefined|null is not/i);
    }
  });

  it('never evaluates user text as code', () => {
    // These would produce a number or a side effect if `eval` were involved.
    expect(evaluateExpression('1+1;return 99').ok).toBe(false);
    expect(evaluateExpression('globalThis').ok).toBe(false);
    expect(evaluateExpression('constructor').ok).toBe(false);
    // Brackets are a feature, not a scripting escape hatch: they group, and
    // nothing inside them is treated as code.
    const grouped = evaluateExpression('(1+1)');
    expect(grouped.ok).toBe(true);
    expect(grouped.ok ? grouped.value : null).toBe(2);
    expect(evaluateExpression('(1+1);return 99').ok).toBe(false);
  });

  it('reports an empty expression distinctly from an invalid one', () => {
    failure(evaluateExpression(''), 'EMPTY_EXPRESSION');
    failure(evaluateExpression('2+'), 'INVALID_EXPRESSION');
    failure(evaluateExpression('2×÷3'), 'INVALID_EXPRESSION');
  });

  it('reports overflow rather than returning Infinity', () => {
    failure(evaluateExpression('1e308×10'), 'RESULT_NOT_FINITE');
  });
});

describe('formatting', () => {
  it('groups thousands for display but keeps history re-parseable', () => {
    const result = success('1234567.5+0.25');
    expect(result.formatted).toBe('1,234,567.75');
    expect(result.canonical).toBe('1234567.75');
  });

  it('rounds to twelve significant digits', () => {
    expect(formatNumber(1 / 3)).toBe('0.333333333333');
    expect(formatNumber(2 / 3)).toBe('0.666666666667');
  });

  it('switches to scientific notation for very large numbers', () => {
    expect(formatNumber(1e308)).toBe('1e+308');
    expect(evaluateExpression('1e+308').ok).toBe(true);
  });

  it('switches to scientific notation for very small numbers and round-trips', () => {
    const tiny = formatNumber(1e-9);
    expect(tiny).toBe('1e-9');
    expect(evaluateExpression(tiny).ok).toBe(true);
  });

  it('normalises exponential text', () => {
    expect(normalizeExponential('1.2300e+21')).toBe('1.23e+21');
    expect(normalizeExponential('1.000e-7')).toBe('1e-7');
    expect(normalizeExponential('not-a-number')).toBe('not-a-number');
  });

  it('groups digits without touching the decimal part', () => {
    expect(groupNumberLiteral('1234567')).toBe('1,234,567');
    expect(groupNumberLiteral('1234567.891')).toBe('1,234,567.891');
    expect(groupNumberLiteral('-1234')).toBe('-1,234');
    expect(groupNumberLiteral('0.5')).toBe('0.5');
    expect(groupNumberLiteral('abc')).toBe('abc');
  });

  it('never returns negative zero', () => {
    expect(formatNumber(-0)).toBe('0');
  });
});

describe('tokenize', () => {
  it('produces numbers, operators and percentages in order', () => {
    const tokens = tokenize('12+3%');
    expect(tokens.map((token) => token.type)).toEqual(['number', 'operator', 'number', 'percent']);
    expect(tokens[0]).toMatchObject({ type: 'number', text: '12', position: 0 });
  });

  it('ignores whitespace between tokens', () => {
    expect(tokenize(' 12 + 3 ').map((token) => token.type)).toEqual([
      'number',
      'operator',
      'number',
    ]);
    expect(tokenize('   ').length).toBe(0);
  });

  it('treats a comma as a separator, never as a thousands separator', () => {
    // Grouping is a display concern (`formatNumber`), and the canonical string
    // the engine parses never carries separators. A pasted "1,000" is therefore
    // read as two adjacent numbers and rejected, rather than guessed at.
    expect(tokenize('1,000').map((token) => token.type)).toEqual(['number', 'number']);
    failure(evaluateExpression('1,000+1'), 'INVALID_EXPRESSION');
  });
});

describe('evaluateExpression - precedence and associativity', () => {
  it('evaluates multiplication and division before addition and subtraction', () => {
    expect(success('2+3×4').value).toBe(14);
    expect(success('2×3+4').value).toBe(10);
    expect(success('2+8÷4').value).toBe(4);
    expect(success('10-2×3').value).toBe(4);
  });

  it('evaluates equally ranked operators from left to right', () => {
    expect(success('20÷5×2').value).toBe(8);
    expect(success('10-3-2').value).toBe(5);
  });

  it('supports chained expressions', () => {
    expect(success('1+2+3+4+5').value).toBe(15);
    expect(success('2×3×4').value).toBe(24);
  });

  it('honours unary signs', () => {
    expect(success('-5+3').value).toBe(-2);
    expect(success('5×-2').value).toBe(-10);
    expect(success('-2×-3').value).toBe(6);
    expect(success('+7').value).toBe(7);
  });

  it('applies the relative percentage rule to subtraction as well', () => {
    expect(success('200-10%').value).toBe(180);
  });

  it('treats a bare percentage as a fraction', () => {
    expect(success('50%').value).toBe(0.5);
    expect(success('200÷10%').value).toBe(2000);
  });

  it('accepts keyboard aliases and Unicode operator variants', () => {
    expect(success('2*3').value).toBe(6);
    expect(success('6/3').value).toBe(2);
    expect(success('6\u22123').value).toBe(3); // U+2212 MINUS SIGN
    expect(success('2\u00b73').value).toBe(6); // U+00B7 MIDDLE DOT
    expect(success('10\u20133').value).toBe(7); // U+2013 EN DASH
  });

  it('re-parses the scientific notation it prints', () => {
    // A result reused as an operand is stored in exponential form, so the
    // engine must be able to read its own output back.
    expect(success('1e2+1').value).toBe(101);
    expect(success('-1.5e+3').value).toBe(-1500);
  });
});
