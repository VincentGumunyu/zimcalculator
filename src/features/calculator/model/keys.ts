import type { OperatorSymbol } from '../engine';

/** A single decimal digit as produced by the keypad or a physical keyboard. */
export type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

/**
 * Everything the scientific keypad can do.
 *
 * The list is the single source of truth for what the engine is able to
 * evaluate, so a button can never offer a function the parser does not know.
 */
export type ScientificOperation =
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
  | 'pow10'
  | 'square'
  | 'cube'
  | 'power'
  | 'pi'
  | 'e'
  | 'open-bracket'
  | 'close-bracket';

/**
 * Every action the calculator understands.
 *
 * The interface dispatches these, and `applyKey` is the only place that decides
 * what they mean. No component contains calculation logic.
 */
export type CalculatorKey =
  | { readonly type: 'digit'; readonly digit: Digit }
  | { readonly type: 'decimal' }
  | { readonly type: 'operator'; readonly operator: OperatorSymbol }
  | { readonly type: 'percent' }
  | { readonly type: 'sign' }
  | { readonly type: 'equals' }
  | { readonly type: 'delete' }
  | { readonly type: 'clear' }
  | { readonly type: 'scientific'; readonly operation: ScientificOperation }
  | { readonly type: 'angle-mode' };

/** Visual grouping used for styling and for screen-reader hints. */
export type KeyVariant = 'digit' | 'operator' | 'function' | 'equals';

export interface KeypadButton {
  readonly key: CalculatorKey;
  readonly label: string;
  readonly ariaLabel: string;
  readonly variant: KeyVariant;
}

/**
 * One key of the scientific pad.
 *
 * A key carries a second operation as well, so the "2nd" layer is a change of
 * what a button does rather than a different set of buttons.
 */
export interface ScientificKeyDefinition {
  readonly operation: ScientificOperation;
  readonly label: string;
  readonly ariaLabel: string;
  readonly second?: {
    readonly operation: ScientificOperation;
    readonly label: string;
    readonly ariaLabel: string;
  };
}

/** Stable identifier, used for React keys and for browser test selectors. */
export function keyId(key: CalculatorKey): string {
  switch (key.type) {
    case 'digit':
      return `digit-${key.digit}`;
    case 'decimal':
      return 'decimal';
    case 'operator':
      return `operator-${key.operator}`;
    case 'percent':
      return 'percent';
    case 'sign':
      return 'sign';
    case 'equals':
      return 'equals';
    case 'delete':
      return 'delete';
    case 'clear':
      return 'clear';
    case 'scientific':
      return `scientific-${key.operation}`;
    case 'angle-mode':
      return 'angle-mode';
  }
}

export function digitKey(digit: Digit): CalculatorKey {
  return { type: 'digit', digit };
}

function digit(digitValue: Digit): KeypadButton {
  return {
    key: digitKey(digitValue),
    label: digitValue,
    ariaLabel: digitValue,
    variant: 'digit',
  };
}

/**
 * The keypad layout, as data rather than markup.
 *
 * Row order matches the convention users already have from stock Android
 * calculators: clear/delete/percent/divide, then descending digits with the
 * operator on the right, and equals in the bottom-right corner.
 */
export const KEYPAD_ROWS: readonly (readonly KeypadButton[])[] = [
  [
    { key: { type: 'clear' }, label: 'AC', ariaLabel: 'Clear everything', variant: 'function' },
    { key: { type: 'delete' }, label: '\u232B', ariaLabel: 'Delete last character', variant: 'function' },
    { key: { type: 'percent' }, label: '%', ariaLabel: 'Percent', variant: 'function' },
    { key: { type: 'operator', operator: '÷' }, label: '÷', ariaLabel: 'Divide', variant: 'operator' },
  ],
  [
    digit('7'),
    digit('8'),
    digit('9'),
    { key: { type: 'operator', operator: '×' }, label: '×', ariaLabel: 'Multiply', variant: 'operator' },
  ],
  [
    digit('4'),
    digit('5'),
    digit('6'),
    { key: { type: 'operator', operator: '-' }, label: '\u2212', ariaLabel: 'Subtract', variant: 'operator' },
  ],
  [
    digit('1'),
    digit('2'),
    digit('3'),
    { key: { type: 'operator', operator: '+' }, label: '+', ariaLabel: 'Add', variant: 'operator' },
  ],
  [
    { key: { type: 'sign' }, label: '+/-', ariaLabel: 'Change sign', variant: 'function' },
    digit('0'),
    { key: { type: 'decimal' }, label: '.', ariaLabel: 'Decimal point', variant: 'digit' },
    { key: { type: 'equals' }, label: '=', ariaLabel: 'Equals', variant: 'equals' },
  ],
];

/**
 * The scientific pad.
 *
 * Two rows of six, laid out so that the trigonometric functions sit together
 * on the left and the constants on the right, which is where a hand expects
 * them. Every key also carries a "2nd" operation: the inverse functions, the
 * cube root and the cube.
 */
export const SCIENTIFIC_ROWS: readonly (readonly ScientificKeyDefinition[])[] = [
  [
    {
      operation: 'sin',
      label: 'sin',
      ariaLabel: 'Sine',
      second: { operation: 'asin', label: 'sin⁻¹', ariaLabel: 'Inverse sine' },
    },
    {
      operation: 'cos',
      label: 'cos',
      ariaLabel: 'Cosine',
      second: { operation: 'acos', label: 'cos⁻¹', ariaLabel: 'Inverse cosine' },
    },
    {
      operation: 'tan',
      label: 'tan',
      ariaLabel: 'Tangent',
      second: { operation: 'atan', label: 'tan⁻¹', ariaLabel: 'Inverse tangent' },
    },
    {
      operation: 'sqrt',
      label: '√',
      ariaLabel: 'Square root',
      second: { operation: 'cbrt', label: '∛', ariaLabel: 'Cube root' },
    },
    {
      operation: 'open-bracket',
      label: '(',
      ariaLabel: 'Open bracket',
    },
    {
      operation: 'close-bracket',
      label: ')',
      ariaLabel: 'Close bracket',
    },
  ],
  [
    {
      operation: 'log',
      label: 'log',
      ariaLabel: 'Logarithm base ten',
      second: { operation: 'pow10', label: '10ˣ', ariaLabel: 'Ten to the power of' },
    },
    {
      operation: 'ln',
      label: 'ln',
      ariaLabel: 'Natural logarithm',
      second: { operation: 'exp', label: 'eˣ', ariaLabel: 'Exponential' },
    },
    {
      operation: 'square',
      label: 'x²',
      ariaLabel: 'Square',
      second: { operation: 'cube', label: 'x³', ariaLabel: 'Cube' },
    },
    {
      operation: 'power',
      label: 'xʸ',
      ariaLabel: 'Power',
    },
    {
      operation: 'pi',
      label: 'π',
      ariaLabel: 'Pi',
    },
    {
      operation: 'e',
      label: 'e',
      ariaLabel: 'Euler number',
    },
  ],
];

/**
 * The operation a scientific key performs in the given layer.
 *
 * The second layer only applies to the keys that have one; the rest keep
 * doing what they always do.
 */
export function resolveScientificOperation(
  definition: ScientificKeyDefinition,
  second: boolean,
): { readonly operation: ScientificOperation; readonly label: string; readonly ariaLabel: string } {
  if (second && definition.second !== undefined) {
    return definition.second;
  }
  return definition;
}
