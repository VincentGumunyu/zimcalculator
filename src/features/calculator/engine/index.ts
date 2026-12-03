import { closeOpenBrackets } from './brackets';
import { isCalculatorError, type CalculatorErrorCode } from './errors';
import { evaluateAst, type EvaluationOptions } from './evaluator';
import { formatNumber, toCanonicalNumberString } from './format';
import { parseExpression } from './parser';

export { CalculatorError, isCalculatorError } from './errors';
export type { CalculatorErrorCode } from './errors';
export { evaluateAst } from './evaluator';
export type { EvaluationOptions } from './evaluator';
export { closeFunctionBracket, closeOpenBrackets, countOpenBrackets, findOpenBracket } from './brackets';
export {
  formatExpressionForDisplay,
  formatNumber,
  groupNumberLiteral,
  normalizeExponential,
  roundToSignificantDigits,
  toCanonicalNumberString,
} from './format';
export { parseExpression } from './parser';
export type { AstNode } from './parser';
export {
  describeToken,
  isDigit,
  isLetter,
  isOperandCharacter,
  isOperatorSymbol,
  FUNCTION_NAMES,
  OPERATOR_SYMBOLS,
  tokenize,
} from './tokens';
export type { ConstantName, FunctionName, OperatorSymbol, Token } from './tokens';

export interface EvaluationSuccess {
  readonly ok: true;
  readonly value: number;
  /** Display form, e.g. `1,234.5`. */
  readonly formatted: string;
  /** Canonical form, e.g. `1234.5`, safe to re-parse. */
  readonly canonical: string;
}

export interface EvaluationFailure {
  readonly ok: false;
  readonly code: CalculatorErrorCode;
  /** Message intended for display. Never contains technical or private data. */
  readonly message: string;
}

export type EvaluationResult = EvaluationSuccess | EvaluationFailure;

/**
 * The only public entry point for evaluating user input.
 *
 * This function never throws and never returns partial output: every failure
 * mode (empty input, malformed input, division by zero, a value outside the
 * range of a function, overflow) becomes a discriminated failure value that
 * the UI can render directly.
 */
export function evaluateExpression(
  expression: string,
  options: EvaluationOptions = {},
): EvaluationResult {
  try {
    // A function always inserts its opening bracket, so the closing one is
    // usually still missing when the user presses "=".
    const ast = parseExpression(closeOpenBrackets(expression));
    const value = evaluateAst(ast, options);

    if (!Number.isFinite(value)) {
      return {
        ok: false,
        code: 'RESULT_NOT_FINITE',
        message: 'That result is too large to calculate.',
      };
    }

    return {
      ok: true,
      value,
      formatted: formatNumber(value),
      canonical: toCanonicalNumberString(value),
    };
  } catch (error) {
    if (isCalculatorError(error)) {
      return { ok: false, code: error.code, message: error.message };
    }
    // Defensive: an unexpected internal failure must still be a safe, generic
    // message rather than a leaked stack trace.
    return {
      ok: false,
      code: 'INVALID_EXPRESSION',
      message: 'That calculation could not be completed.',
    };
  }
}
