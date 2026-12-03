import { CalculatorError } from './errors';

/**
 * Display and canonicalisation formatting for numbers.
 *
 * Two representations are produced:
 *  - the *display* form, rounded to 12 significant digits and grouped with
 *    commas, which is what the user reads;
 *  - the *canonical* form, a plain round-trippable string used when a result is
 *    reused as an operand or persisted in history.
 *
 * Rounding to 12 significant digits removes binary floating point noise such as
 * `0.30000000000000004` while keeping every value an ordinary calculator shows.
 */

const SIGNIFICANT_DIGITS = 12;

/** Above this magnitude the result is shown in scientific notation. */
const SCIENTIFIC_NOTATION_HIGH = 1e15;

/** Below this magnitude JavaScript itself switches to scientific notation. */
const SCIENTIFIC_NOTATION_LOW = 1e-6;

const NUMBER_LITERAL_PATTERN = /\d+(?:\.\d*)?|\.\d+/g;

/**
 * Functions whose canonical name is longer than the symbol people expect.
 *
 * The canonical expression keeps a name that can be parsed back
 * unambiguously; the display shows the familiar form.
 */
const DISPLAY_ALIASES: readonly (readonly [string, string])[] = [
  ['pow10(', '10^('],
  ['exp(', 'e^('],
];

/** Removes floating point noise by rounding to a fixed number of digits. */
export function roundToSignificantDigits(value: number): number {
  return Number.parseFloat(value.toPrecision(SIGNIFICANT_DIGITS));
}

/** Formats a finite number for display, with digit grouping. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new CalculatorError('RESULT_NOT_FINITE', 'That result cannot be displayed.');
  }
  return groupNumberLiteral(toPlainNumberString(value));
}

/**
 * Formats a number as a plain, re-parseable string without grouping.
 *
 * Used for persisting results and for continuing a calculation from a result.
 */
export function toCanonicalNumberString(value: number): string {
  if (!Number.isFinite(value)) {
    throw new CalculatorError('RESULT_NOT_FINITE', 'That result cannot be stored.');
  }
  return toPlainNumberString(value);
}

function toPlainNumberString(value: number): string {
  const rounded = roundToSignificantDigits(value);
  if (rounded === 0) {
    // Normalises -0 to "0".
    return '0';
  }
  const magnitude = Math.abs(rounded);
  if (magnitude >= SCIENTIFIC_NOTATION_HIGH || magnitude < SCIENTIFIC_NOTATION_LOW) {
    return normalizeExponential(rounded.toExponential());
  }
  return String(rounded);
}

/** Turns `1.2300e+21` into `1.23e+21`. */
export function normalizeExponential(text: string): string {
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]?\d+)$/.exec(text);
  if (match === null) {
    return text;
  }
  const sign = match[1] ?? '';
  const leadingDigit = match[2] ?? '';
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const exponent = Number(match[4] ?? '0');
  const mantissa = fraction.length > 0 ? `${leadingDigit}.${fraction}` : leadingDigit;
  const exponentText = exponent >= 0 ? `+${exponent}` : String(exponent);
  return `${sign}${mantissa}e${exponentText}`;
}

/** Inserts thousands separators into a plain numeric literal. */
export function groupNumberLiteral(literal: string): string {
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(literal);
  if (match === null) {
    return literal;
  }
  const sign = match[1] ?? '';
  const integerPart = match[2] ?? '';
  const fractionPart = match[3];

  if (integerPart.length === 0) {
    // Values such as ".5" have nothing to group.
    return literal;
  }

  const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fractionPart === undefined ? `${sign}${grouped}` : `${sign}${grouped}.${fractionPart}`;
}

/**
 * Groups the number literals inside an expression for display.
 *
 * The expression string itself is never modified, so parsing stays unaffected.
 * Scientific notation literals are left untouched by the literal pattern.
 */
export function formatExpressionForDisplay(expression: string): string {
  const readable = DISPLAY_ALIASES.reduce(
    (text, [canonical, display]) => text.replaceAll(canonical, display),
    expression,
  );

  return readable.replace(NUMBER_LITERAL_PATTERN, (literal) => groupNumberLiteral(literal));
}
