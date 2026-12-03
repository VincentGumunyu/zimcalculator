import { CalculatorError } from './errors';

/**
 * Symbolic operators used in canonical expressions.
 *
 * `×` and `÷` are stored (not `*` and `/`) so that a single canonical string
 * can be displayed to the user, persisted in history and re-parsed.
 */
export type OperatorSymbol = '+' | '-' | '×' | '÷';

export const OPERATOR_SYMBOLS: readonly OperatorSymbol[] = ['+', '-', '×', '÷'];

const OPERATOR_ALIASES: Readonly<Record<string, OperatorSymbol>> = {
  '+': '+',
  '-': '-',
  '\u2212': '-', // U+2212 MINUS SIGN, produced by some keyboards
  '\u2013': '-', // U+2013 EN DASH
  '×': '×',
  '*': '×',
  '·': '×',
  '÷': '÷',
  '/': '÷',
};

/** Constants the calculator knows by name. */
export type ConstantName = 'pi' | 'e';

/**
 * Functions the calculator can evaluate.
 *
 * The list is closed on purpose: an unknown name is reported as an error
 * rather than being looked up somewhere, so no user text ever becomes a
 * property access.
 */
export type FunctionName =
  | 'sin'
  | 'cos'
  | 'tan'
  | 'asin'
  | 'acos'
  | 'atan'
  | 'sqrt'
  | 'cbrt'
  | 'log'
  | 'ln'
  | 'exp'
  | 'pow10';

export const FUNCTION_NAMES: readonly FunctionName[] = [
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'cbrt',
  'log',
  'ln',
  'exp',
  'pow10',
];

/** Every accepted spelling of a function, mapped to its canonical name. */
const FUNCTION_ALIASES: Readonly<Record<string, FunctionName>> = {
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  asin: 'asin',
  arcsin: 'asin',
  acos: 'acos',
  arccos: 'acos',
  atan: 'atan',
  arctan: 'atan',
  sqrt: 'sqrt',
  cbrt: 'cbrt',
  log: 'log',
  ln: 'ln',
  exp: 'exp',
  pow10: 'pow10',
};

/** Every accepted spelling of a constant, mapped to its canonical name. */
const CONSTANT_ALIASES: Readonly<Record<string, ConstantName>> = {
  pi: 'pi',
  e: 'e',
};

export type Token =
  | { readonly type: 'number'; readonly text: string; readonly position: number }
  | { readonly type: 'operator'; readonly symbol: OperatorSymbol; readonly position: number }
  | { readonly type: 'percent'; readonly position: number }
  | { readonly type: 'power'; readonly position: number }
  | { readonly type: 'square'; readonly position: number }
  | { readonly type: 'cube'; readonly position: number }
  | { readonly type: 'open-bracket'; readonly position: number }
  | { readonly type: 'close-bracket'; readonly position: number }
  | { readonly type: 'constant'; readonly name: ConstantName; readonly position: number }
  | { readonly type: 'function'; readonly name: FunctionName; readonly position: number };

export function isOperatorSymbol(value: string): value is OperatorSymbol {
  return OPERATOR_SYMBOLS.includes(value as OperatorSymbol);
}

/** Characters that may appear inside the numeric literal of an operand. */
export function isOperandCharacter(value: string): boolean {
  return isDigit(value) || value === '.' || value === '%';
}

export function isDigit(value: string): boolean {
  return value >= '0' && value <= '9';
}

export function isLetter(value: string): boolean {
  return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z');
}

const NUMBER_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const WHITESPACE = new Set([' ', '\t', '\n', '\r', '\u00a0', ',']);

/**
 * Converts an expression string into tokens.
 *
 * Throws `CalculatorError('INVALID_EXPRESSION')` for characters the grammar
 * does not support, which is how invalid input is reported instead of failing
 * silently or being coerced.
 */
export function tokenize(input: string): readonly Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < input.length) {
    const character = input.charAt(index);

    if (WHITESPACE.has(character)) {
      index += 1;
      continue;
    }

    if (isDigit(character) || character === '.') {
      const start = index;
      let seenDecimalPoint = false;

      while (index < input.length) {
        const current = input.charAt(index);
        if (isDigit(current)) {
          index += 1;
          continue;
        }
        if (current === '.' && !seenDecimalPoint) {
          seenDecimalPoint = true;
          index += 1;
          continue;
        }
        break;
      }

      // Optional scientific-notation exponent, used when a previous result is
      // reused as an operand (for example "-1.5e+21").
      const exponentStart = index;
      if (input.charAt(index) === 'e' || input.charAt(index) === 'E') {
        let probe = index + 1;
        const sign = input.charAt(probe);
        if (sign === '+' || sign === '-') {
          probe += 1;
        }
        if (isDigit(input.charAt(probe))) {
          while (probe < input.length && isDigit(input.charAt(probe))) {
            probe += 1;
          }
          index = probe;
        } else {
          index = exponentStart;
        }
      }

      const text = input.slice(start, index);
      if (!NUMBER_PATTERN.test(text)) {
        throw new CalculatorError('INVALID_EXPRESSION', `"${text}" is not a valid number.`);
      }
      tokens.push({ type: 'number', text, position: start });
      continue;
    }

    const symbol = OPERATOR_ALIASES[character];
    if (symbol !== undefined) {
      tokens.push({ type: 'operator', symbol, position: index });
      index += 1;
      continue;
    }

    if (character === '%') {
      tokens.push({ type: 'percent', position: index });
      index += 1;
      continue;
    }

    if (character === '^') {
      tokens.push({ type: 'power', position: index });
      index += 1;
      continue;
    }

    if (character === '\u00b2') {
      // U+00B2 SUPERSCRIPT TWO, the postfix square.
      tokens.push({ type: 'square', position: index });
      index += 1;
      continue;
    }

    if (character === '\u00b3') {
      // U+00B3 SUPERSCRIPT THREE, the postfix cube.
      tokens.push({ type: 'cube', position: index });
      index += 1;
      continue;
    }

    if (character === '(') {
      tokens.push({ type: 'open-bracket', position: index });
      index += 1;
      continue;
    }

    if (character === ')') {
      tokens.push({ type: 'close-bracket', position: index });
      index += 1;
      continue;
    }

    if (character === '\u03c0') {
      // U+03C0 GREEK SMALL LETTER PI.
      tokens.push({ type: 'constant', name: 'pi', position: index });
      index += 1;
      continue;
    }

    if (character === '\u221a') {
      // U+221A SQUARE ROOT.
      tokens.push({ type: 'function', name: 'sqrt', position: index });
      index += 1;
      continue;
    }

    if (character === '\u221b') {
      // U+221B CUBE ROOT.
      tokens.push({ type: 'function', name: 'cbrt', position: index });
      index += 1;
      continue;
    }

    if (isLetter(character)) {
      const start = index;
      while (index < input.length && isLetter(input.charAt(index))) {
        index += 1;
      }
      const word = input.slice(start, index);
      const lowered = word.toLowerCase();

      const functionName = FUNCTION_ALIASES[lowered];
      if (functionName !== undefined) {
        tokens.push({ type: 'function', name: functionName, position: start });
        continue;
      }

      const constantName = CONSTANT_ALIASES[lowered];
      if (constantName !== undefined) {
        tokens.push({ type: 'constant', name: constantName, position: start });
        continue;
      }

      throw new CalculatorError(
        'INVALID_EXPRESSION',
        `"${word}" is not something this calculator knows.`,
      );
    }

    throw new CalculatorError(
      'INVALID_EXPRESSION',
      `"${character}" cannot be used in a calculation.`,
    );
  }

  return tokens;
}

/** A readable name for a token, used in error messages. */
export function describeToken(token: Token): string {
  switch (token.type) {
    case 'number':
      return token.text;
    case 'operator':
      return token.symbol;
    case 'percent':
      return '%';
    case 'power':
      return '^';
    case 'square':
      return '\u00b2';
    case 'cube':
      return '\u00b3';
    case 'open-bracket':
      return '(';
    case 'close-bracket':
      return ')';
    case 'constant':
      return token.name === 'pi' ? '\u03c0' : 'e';
    case 'function':
      return token.name;
  }
}
