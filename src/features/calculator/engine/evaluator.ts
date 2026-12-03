import type { AngleMode } from '@/types';
import { CalculatorError } from './errors';
import type { AstNode } from './parser';
import type { FunctionName, OperatorSymbol } from './tokens';

/** How the trigonometric functions read and write angles. */
export interface EvaluationOptions {
  /** Angle unit for sin, cos, tan and their inverses. Defaults to degrees. */
  readonly angleMode?: AngleMode;
}

/**
 * Evaluates a parsed expression tree.
 *
 * Percentage semantics follow the convention used by mainstream mobile
 * calculators, which is what pilot users will already expect:
 *
 *   - `50%`        -> 0.5
 *   - `200+10%`    -> 220   (10% *of the left operand* is added)
 *   - `200-10%`    -> 180
 *   - `200×10%`    -> 20    (a bare percentage is a fraction)
 *   - `200÷10%`    -> 2000
 */
export function evaluateAst(node: AstNode, options: EvaluationOptions = {}): number {
  switch (node.kind) {
    case 'number':
      return node.value;

    case 'constant':
      return node.name === 'pi' ? Math.PI : Math.E;

    case 'unary': {
      const value = evaluateAst(node.operand, options);
      return node.operator === '-' ? -value : value;
    }

    case 'percent':
      return evaluateAst(node.operand, options) / 100;

    case 'power': {
      const base = evaluateAst(node.base, options);
      const exponent = evaluateAst(node.exponent, options);
      const value = Math.pow(base, exponent);
      if (Number.isNaN(value)) {
        // A negative base with a fractional exponent has no real answer.
        throw new CalculatorError('OUT_OF_DOMAIN', 'That power has no real answer.');
      }
      return value;
    }

    case 'call': {
      const argument = evaluateAst(node.argument, options);
      return evaluateFunction(node.name, argument, options.angleMode ?? 'deg');
    }

    case 'binary':
      return evaluateBinary(node.operator, node.left, node.right, options);
  }
}

function evaluateBinary(
  operator: OperatorSymbol,
  leftNode: AstNode,
  rightNode: AstNode,
  options: EvaluationOptions,
): number {
  const left = evaluateAst(leftNode, options);
  const right = resolveRightOperand(operator, rightNode, left, options);

  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '×':
      return left * right;
    case '÷':
      if (right === 0) {
        throw new CalculatorError('DIVISION_BY_ZERO', 'Cannot divide by zero.');
      }
      return left / right;
  }
}

/**
 * Resolves the right-hand operand of a binary operation.
 *
 * For additive operations a trailing percentage is relative to the left-hand
 * value; for everything else it is a plain fraction.
 */
function resolveRightOperand(
  operator: OperatorSymbol,
  rightNode: AstNode,
  leftValue: number,
  options: EvaluationOptions,
): number {
  if ((operator === '+' || operator === '-') && rightNode.kind === 'percent') {
    return (leftValue * evaluateAst(rightNode.operand, options)) / 100;
  }
  return evaluateAst(rightNode, options);
}

/**
 * Evaluates one function call.
 *
 * The angle unit is applied here and nowhere else, so switching between
 * degrees and radians changes every trigonometric result consistently.
 */
function evaluateFunction(name: FunctionName, argument: number, angleMode: AngleMode): number {
  switch (name) {
    case 'sin':
      return Math.sin(toRadians(argument, angleMode));

    case 'cos':
      return Math.cos(toRadians(argument, angleMode));

    case 'tan': {
      if (angleMode === 'deg' && isRightAngle(argument)) {
        throw new CalculatorError('OUT_OF_DOMAIN', 'Tangent is not defined at that angle.');
      }
      return Math.tan(toRadians(argument, angleMode));
    }

    case 'asin':
      return fromRadians(Math.asin(requireUnitInterval(argument)), angleMode);

    case 'acos':
      return fromRadians(Math.acos(requireUnitInterval(argument)), angleMode);

    case 'atan':
      return fromRadians(Math.atan(argument), angleMode);

    case 'sqrt':
      if (argument < 0) {
        throw new CalculatorError(
          'OUT_OF_DOMAIN',
          'Cannot take the square root of a negative number.',
        );
      }
      return Math.sqrt(argument);

    case 'cbrt':
      return Math.cbrt(argument);

    case 'log':
      if (argument <= 0) {
        throw new CalculatorError(
          'OUT_OF_DOMAIN',
          'A logarithm needs a number greater than zero.',
        );
      }
      return Math.log10(argument);

    case 'ln':
      if (argument <= 0) {
        throw new CalculatorError(
          'OUT_OF_DOMAIN',
          'A logarithm needs a number greater than zero.',
        );
      }
      return Math.log(argument);

    case 'exp':
      return Math.exp(argument);

    case 'pow10':
      return Math.pow(10, argument);
  }
}

function toRadians(value: number, angleMode: AngleMode): number {
  return angleMode === 'deg' ? (value * Math.PI) / 180 : value;
}

function fromRadians(value: number, angleMode: AngleMode): number {
  return angleMode === 'deg' ? (value * 180) / Math.PI : value;
}

/** True for 90°, 270° and every other angle a quarter turn away from 0°. */
function isRightAngle(degrees: number): boolean {
  const normalized = ((degrees % 180) + 180) % 180;
  return normalized === 90;
}

function requireUnitInterval(value: number): number {
  if (value < -1 || value > 1) {
    throw new CalculatorError(
      'OUT_OF_DOMAIN',
      'That value is outside the range this function accepts.',
    );
  }
  return value;
}
