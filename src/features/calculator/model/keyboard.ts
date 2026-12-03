import type { CalculatorKey, Digit, ScientificOperation } from './keys';

/**
 * Minimal shape of a keyboard event.
 *
 * Declared structurally so key mapping can be unit tested without a DOM and so
 * the reducer stays independent of React and of the browser.
 */
export interface KeyEventLike {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}

const OPERATOR_KEYS: Readonly<Record<string, string>> = {
  '+': '+',
  '-': '-',
  '*': '×',
  '×': '×',
  x: '×',
  X: '×',
  '/': '÷',
  '÷': '÷',
};

/**
 * Shortcuts for the scientific functions.
 *
 * The letters are the ones a calculator on a desk uses, and none of them were
 * owned by the calculator before, so no shortcut takes a key away.
 */
const SCIENTIFIC_KEYS: Readonly<Record<string, ScientificOperation>> = {
  '(': 'open-bracket',
  ')': 'close-bracket',
  '^': 'power',
  s: 'sin',
  S: 'sin',
  c: 'cos',
  C: 'cos',
  t: 'tan',
  T: 'tan',
  r: 'sqrt',
  R: 'sqrt',
  l: 'log',
  L: 'log',
  n: 'ln',
  N: 'ln',
  p: 'pi',
  P: 'pi',
  e: 'e',
  E: 'e',
};

/**
 * Maps a physical keyboard event to a calculator key.
 *
 * Returns `null` for anything not owned by the calculator. Events carrying a
 * modifier are always ignored so that browser and OS shortcuts keep working.
 */
export function calculatorKeyFromEvent(event: KeyEventLike): CalculatorKey | null {
  if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) {
    return null;
  }

  const { key } = event;

  if (isDigitString(key)) {
    return { type: 'digit', digit: key };
  }

  if (key === '.' || key === ',') {
    return { type: 'decimal' };
  }

  if (key === '%') {
    return { type: 'percent' };
  }

  const operator = OPERATOR_KEYS[key];
  if (operator !== undefined) {
    return { type: 'operator', operator: operator as '+' | '-' | '×' | '÷' };
  }

  const scientific = SCIENTIFIC_KEYS[key];
  if (scientific !== undefined) {
    return { type: 'scientific', operation: scientific };
  }

  if (key === 'Enter' || key === 'NumpadEnter' || key === '=') {
    // Covers the main return key, the numeric keypad enter and "=".
    return { type: 'equals' };
  }

  if (key === 'Backspace') {
    return { type: 'delete' };
  }

  if (key === 'Escape' || key === 'Delete') {
    return { type: 'clear' };
  }

  return null;
}

function isDigitString(value: string): value is Digit {
  return value.length === 1 && value >= '0' && value <= '9';
}
