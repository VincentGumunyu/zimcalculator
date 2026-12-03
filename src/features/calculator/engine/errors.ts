/**
 * Error types for the calculator engine.
 *
 * The engine never throws raw errors across its public boundary: the public
 * `evaluateExpression` converts everything into a discriminated result so the
 * UI has no reason to catch. These classes exist so internal stages can signal
 * *why* an evaluation failed in a way that is safe to display.
 */

export type CalculatorErrorCode =
  /** No expression was entered. */
  | 'EMPTY_EXPRESSION'
  /** The expression is not well formed (unexpected or unsupported input). */
  | 'INVALID_EXPRESSION'
  /** The expression divides by zero. */
  | 'DIVISION_BY_ZERO'
  /** The mathematical result cannot be represented as a finite number. */
  | 'RESULT_NOT_FINITE'
  /** The value is outside the range the function accepts, e.g. log(-1). */
  | 'OUT_OF_DOMAIN';

export class CalculatorError extends Error {
  readonly code: CalculatorErrorCode;

  constructor(code: CalculatorErrorCode, message: string) {
    super(message);
    this.name = 'CalculatorError';
    this.code = code;
  }
}

export function isCalculatorError(value: unknown): value is CalculatorError {
  return value instanceof CalculatorError;
}
