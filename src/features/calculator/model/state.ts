import type { AngleMode } from '@/types';
import {
  closeFunctionBracket,
  closeOpenBrackets,
  countOpenBrackets,
  evaluateExpression,
  formatExpressionForDisplay,
  isDigit,
  isLetter,
  type CalculatorErrorCode,
  type OperatorSymbol,
} from '../engine';
import type { CalculatorKey, Digit, ScientificOperation } from './keys';

/**
 * The calculator input model.
 *
 * Everything in this file is a pure function of (state, key). No React, no DOM
 * and no timers are involved, which is what makes the arithmetic behaviour
 * exhaustively unit testable.
 */

export type CalculatorPhase = 'empty' | 'editing' | 'result' | 'error';

/** The trailing binary operation, replayed when "=" is pressed again. */
export interface RepeatOperation {
  readonly operator: OperatorSymbol;
  readonly operand: string;
}

export interface CalculatorState {
  /** Canonical expression text, e.g. `2+3×4`. Empty when nothing is entered. */
  readonly expression: string;
  readonly phase: CalculatorPhase;
  /** Display-formatted result, set only once "=" has succeeded. */
  readonly result: string | null;
  /** Canonical result, reused when the user continues calculating. */
  readonly resultValue: string | null;
  readonly errorMessage: string | null;
  readonly errorCode: CalculatorErrorCode | null;
  readonly repeat: RepeatOperation | null;
  /** Angle unit used by the trigonometric functions. */
  readonly angleMode: AngleMode;
}

export const initialCalculatorState: CalculatorState = {
  expression: '',
  phase: 'empty',
  result: null,
  resultValue: null,
  errorMessage: null,
  errorCode: null,
  repeat: null,
  angleMode: 'deg',
};

/**
 * Side effects a key produces.
 *
 * Effects are returned rather than performed so that persisting history stays
 * outside the state machine and the machine stays deterministic in tests.
 */
export interface EvaluationEffect {
  readonly type: 'evaluated';
  readonly expression: string;
  readonly result: string;
  readonly value: string;
}

export interface KeyResult {
  readonly state: CalculatorState;
  readonly effects: readonly EvaluationEffect[];
}

const NO_EFFECTS: readonly EvaluationEffect[] = [];

/** What the expression currently ends with. */
export type OperandKind = 'number' | 'constant' | 'group';

/** A range covering the operand the cursor is currently inside. */
export interface OperandRange {
  readonly start: number;
  readonly text: string;
  readonly negated: boolean;
  readonly kind: OperandKind;
}

/**
 * Locates the trailing operand of an expression.
 *
 * Returns `null` when the expression ends with an operator, which is what stops
 * digit entry from producing input such as `5++`. A trailing constant or a
 * bracketed group counts as an operand too: both are values a new digit can
 * be multiplied with.
 */
export function getCurrentOperand(expression: string): OperandRange | null {
  const last = lastCharacter(expression);

  if (last === '') {
    return null;
  }

  if (last === ')') {
    const start = findGroupStart(expression);
    if (start < 0) {
      return null;
    }
    const negated = isNegatedBefore(expression, start);
    return {
      start: negated ? start - 1 : start,
      text: expression.slice(negated ? start - 1 : start),
      negated,
      kind: 'group',
    };
  }

  if (last === '\u03c0' || (last === 'e' && !isLetter(expression.charAt(expression.length - 2)))) {
    const valueStart = expression.length - 1;
    const negated = isNegatedBefore(expression, valueStart);
    return {
      start: negated ? valueStart - 1 : valueStart,
      text: expression.slice(negated ? valueStart - 1 : valueStart),
      negated,
      kind: 'constant',
    };
  }

  let index = expression.length - 1;

  while (index >= 0) {
    const character = expression.charAt(index);
    if (!isDigit(character) && character !== '.') {
      break;
    }
    index -= 1;
  }

  const end = index + 1;
  let start = end;
  let negated = false;

  if (index >= 0 && expression.charAt(index) === '-') {
    const before = index - 1 >= 0 ? expression.charAt(index - 1) : '';
    const unary = isUnaryContext(before);
    if (unary) {
      start = index;
      negated = true;
    }
  }

  if (start >= expression.length) {
    return null;
  }

  return { start, text: expression.slice(start), negated, kind: 'number' };
}

/** Finds the bracket that opens the group the expression ends with. */
function findGroupStart(expression: string): number {
  let depth = 0;

  for (let index = expression.length - 1; index >= 0; index -= 1) {
    const character = expression.charAt(index);
    if (character === ')') {
      depth += 1;
    } else if (character === '(') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

/** True when the character before a value makes it a negated operand. */
function isNegatedBefore(expression: string, valueStart: number): boolean {
  if (valueStart === 0 || expression.charAt(valueStart - 1) !== '-') {
    return false;
  }
  const before = valueStart - 2 >= 0 ? expression.charAt(valueStart - 2) : '';
  return isUnaryContext(before);
}

/** A minus is a sign, rather than a subtraction, in these positions. */
function isUnaryContext(before: string): boolean {
  return before === '' || isOperatorCharacter(before) || before === '(';
}

function isOperatorCharacter(character: string): boolean {
  return character === '+' || character === '-' || character === '×' || character === '÷';
}

function lastCharacter(expression: string): string {
  return expression.length === 0 ? '' : expression.charAt(expression.length - 1);
}

/**
 * True when the expression ends with a value.
 *
 * Used to decide whether a new function or constant needs an explicit
 * multiplication sign in front of it.
 */
function endsWithValue(expression: string): boolean {
  const last = lastCharacter(expression);

  if (last === '') {
    return false;
  }
  if (
    isDigit(last) ||
    last === '.' ||
    last === ')' ||
    last === '%' ||
    last === '\u00b2' ||
    last === '\u00b3' ||
    last === '\u03c0'
  ) {
    return true;
  }
  if (last === 'e') {
    // The Euler constant, rather than the last letter of a function name.
    return !isLetter(expression.charAt(expression.length - 2));
  }
  return false;
}

function editing(state: CalculatorState, expression: string): CalculatorState {
  return {
    ...initialCalculatorState,
    expression,
    phase: expression.length > 0 ? 'editing' : 'empty',
    angleMode: state.angleMode,
  };
}

/** Applies a key press and reports any side effects the caller must persist. */
export function applyKey(state: CalculatorState, key: CalculatorKey): KeyResult {
  switch (key.type) {
    case 'clear':
      return { state: { ...initialCalculatorState, angleMode: state.angleMode }, effects: NO_EFFECTS };
    case 'delete':
      return { state: applyDelete(state), effects: NO_EFFECTS };
    case 'digit':
      return { state: applyDigit(state, key.digit), effects: NO_EFFECTS };
    case 'decimal':
      return { state: applyDecimal(state), effects: NO_EFFECTS };
    case 'operator':
      return { state: applyOperator(state, key.operator), effects: NO_EFFECTS };
    case 'percent':
      return { state: applyPercent(state), effects: NO_EFFECTS };
    case 'sign':
      return { state: applySign(state), effects: NO_EFFECTS };
    case 'equals':
      return applyEquals(state);
    case 'scientific':
      return { state: applyScientific(state, key.operation), effects: NO_EFFECTS };
    case 'angle-mode':
      return {
        state: { ...state, angleMode: state.angleMode === 'deg' ? 'rad' : 'deg' },
        effects: NO_EFFECTS,
      };
  }
}

function applyDelete(state: CalculatorState): CalculatorState {
  if (state.phase === 'error') {
    // Step back into the expression so the user can correct it.
    return editing(state, state.expression.slice(0, -1));
  }

  if (state.phase === 'result') {
    // Return to the expression that produced the result rather than deleting
    // the answer, so a mistyped calculation can be fixed.
    return editing(state, state.expression);
  }

  return editing(state, state.expression.slice(0, -1));
}

function applyDigit(state: CalculatorState, digit: Digit): CalculatorState {
  if (state.phase === 'result' || state.phase === 'error') {
    return editing(state, digit);
  }

  const operand = getCurrentOperand(state.expression);

  if (operand === null) {
    return editing(state, state.expression + digit);
  }

  if (operand.kind !== 'number') {
    // A constant or a bracketed group cannot absorb a digit: the two are
    // separate factors.
    return editing(state, `${state.expression}\u00d7${digit}`);
  }

  const digitsStart = operand.start + (operand.negated ? 1 : 0);
  const digits = state.expression.slice(digitsStart);

  // Replace a lone leading zero instead of building up "007".
  if (digits === '0') {
    return editing(state, state.expression.slice(0, digitsStart) + digit);
  }

  return editing(state, state.expression + digit);
}

function applyDecimal(state: CalculatorState): CalculatorState {
  if (state.phase === 'result' || state.phase === 'error') {
    return editing(state, '0.');
  }

  const operand = getCurrentOperand(state.expression);

  if (operand === null) {
    return editing(state, state.expression + '0.');
  }

  if (operand.kind !== 'number') {
    return editing(state, `${state.expression}\u00d70.`);
  }

  if (operand.text.includes('.')) {
    // A number literal can only contain one decimal point.
    return state;
  }

  if (!/\d/.test(operand.text)) {
    // Cases such as a trailing unary minus: make it a printable "0.".
    return editing(state, state.expression + '0.');
  }

  return editing(state, state.expression + '.');
}

function applyOperator(state: CalculatorState, operator: OperatorSymbol): CalculatorState {
  if (state.phase === 'error') {
    return state;
  }

  if (state.phase === 'empty') {
    return operator === '-' ? editing(state, '-') : state;
  }

  if (state.phase === 'result') {
    const value = state.resultValue ?? '0';
    return editing(state, value + operator);
  }

  const last = lastCharacter(state.expression);

  if (isOperatorCharacter(last)) {
    // Pressing a second operator replaces the first, except for a minus after
    // × or ÷, where a negative operand is unambiguously intended.
    if (operator === '-' && (last === '×' || last === '÷')) {
      return editing(state, state.expression + '-');
    }
    return editing(state, state.expression.slice(0, -1) + operator);
  }

  // A function key leaves its bracket open, so `sin(30` followed by "+" has to
  // read as `sin(30)+` rather than `sin(30+`.
  return editing(state, closeFunctionBracket(state.expression) + operator);
}

function applyPercent(state: CalculatorState): CalculatorState {
  if (state.phase === 'error') {
    return state;
  }

  if (state.phase === 'result') {
    return editing(state, `${state.resultValue ?? '0'}%`);
  }

  const last = lastCharacter(state.expression);

  if (last.length === 0 || last === '%') {
    return state;
  }
  if (!isDigit(last) && last !== '.' && last !== ')' && last !== '\u00b2' && last !== '\u00b3') {
    return state;
  }

  return editing(state, state.expression + '%');
}

function applySign(state: CalculatorState): CalculatorState {
  if (state.phase === 'result') {
    const value = state.resultValue ?? '0';
    return editing(state, value.startsWith('-') ? value.slice(1) : `-${value}`);
  }

  if (state.phase === 'error') {
    return state;
  }

  if (state.expression.length === 0) {
    return editing(state, '-');
  }

  const operand = getCurrentOperand(state.expression);

  if (operand === null) {
    // Trailing operator: begin a negative operand, but never "5---".
    return lastCharacter(state.expression) === '-' ? state : editing(state, state.expression + '-');
  }

  if (operand.kind === 'group') {
    // A bracketed group cannot carry a sign of its own.
    return state;
  }

  if (operand.negated) {
    return editing(
      state,
      state.expression.slice(0, operand.start) + state.expression.slice(operand.start + 1),
    );
  }

  return editing(
    state,
    state.expression.slice(0, operand.start) + '-' + state.expression.slice(operand.start),
  );
}

/**
 * The text each scientific key inserts.
 *
 * Functions insert their opening bracket, so the user only has to close the
 * ones they open themselves: the calculator closes the rest when it evaluates.
 */
const SCIENTIFIC_TEXT: Readonly<Record<ScientificOperation, string>> = {
  sin: 'sin(',
  cos: 'cos(',
  tan: 'tan(',
  asin: 'asin(',
  acos: 'acos(',
  atan: 'atan(',
  sqrt: '\u221a(',
  cbrt: '\u221b(',
  log: 'log(',
  ln: 'ln(',
  exp: 'exp(',
  pow10: 'pow10(',
  square: '\u00b2',
  cube: '\u00b3',
  power: '^',
  pi: '\u03c0',
  e: 'e',
  'open-bracket': '(',
  'close-bracket': ')',
};

function applyScientific(state: CalculatorState, operation: ScientificOperation): CalculatorState {
  if (state.phase === 'error') {
    // The failed expression is replaced rather than repaired.
    return editing(state, insertScientific('', operation));
  }

  const base = state.phase === 'result' ? (state.resultValue ?? '0') : state.expression;
  return editing(state, insertScientific(base, operation));
}

function insertScientific(expression: string, operation: ScientificOperation): string {
  const text = SCIENTIFIC_TEXT[operation];

  if (operation === 'close-bracket') {
    // Only a bracket that was opened can be closed.
    return countOpenBrackets(expression) > 0 ? expression + text : expression;
  }

  if (operation === 'power') {
    return expression + text;
  }

  if (operation === 'square' || operation === 'cube') {
    // A postfix operator needs a value to apply to.
    return endsWithValue(expression) ? expression + text : expression;
  }

  // A function, a constant or a bracket starts a new factor, so it needs an
  // explicit multiplication sign when the expression already ended with one.
  return endsWithValue(expression) ? `${expression}\u00d7${text}` : expression + text;
}

function applyEquals(state: CalculatorState): KeyResult {
  if (state.phase === 'error' || state.expression.length === 0) {
    return { state, effects: NO_EFFECTS };
  }

  const previous = state.repeat;
  const repeating = state.phase === 'result' && previous !== null;
  const expression = repeating
    ? `${state.resultValue ?? '0'}${previous.operator}${previous.operand}`
    : // A function leaves its bracket open, so it is closed before the
      // calculation is read.
      closeOpenBrackets(state.expression);

  const evaluation = evaluateExpression(expression, { angleMode: state.angleMode });

  if (!evaluation.ok) {
    return {
      state: {
        ...state,
        phase: 'error',
        result: null,
        resultValue: null,
        errorMessage: evaluation.message,
        errorCode: evaluation.code,
        repeat: null,
      },
      effects: NO_EFFECTS,
    };
  }

  return {
    state: {
      expression,
      phase: 'result',
      result: evaluation.formatted,
      resultValue: evaluation.canonical,
      errorMessage: null,
      errorCode: null,
      repeat: repeating ? previous : findRepeatOperation(expression),
      angleMode: state.angleMode,
    },
    effects: [
      {
        type: 'evaluated',
        expression,
        result: evaluation.formatted,
        value: evaluation.canonical,
      },
    ],
  };
}

/**
 * Finds the trailing binary operation so that pressing "=" again repeats it
 * (`2+3=` gives 5, then 8, then 11).
 */
export function findRepeatOperation(expression: string): RepeatOperation | null {
  for (let index = expression.length - 1; index >= 0; index -= 1) {
    const character = expression.charAt(index);
    if (!isOperatorCharacter(character)) {
      continue;
    }

    const before = index - 1 >= 0 ? expression.charAt(index - 1) : '';
    const isBinary = before !== '' && (isDigit(before) || before === '.' || before === '%');
    if (!isBinary) {
      continue;
    }

    const operand = expression.slice(index + 1);
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(operand)) {
      return null;
    }

    return { operator: character as OperatorSymbol, operand };
  }

  return null;
}

export interface CalculatorDisplayModel {
  /** Large line: the number being typed, or the result. */
  readonly primary: string;
  /** Small line above: the expression a result came from. */
  readonly secondary: string | null;
  readonly isError: boolean;
  /** Text pushed to an `aria-live` region. */
  readonly announcement: string;
}

/** Derives everything the display needs from the raw state. */
export function selectDisplay(state: CalculatorState): CalculatorDisplayModel {
  switch (state.phase) {
    case 'empty':
      return { primary: '0', secondary: null, isError: false, announcement: '' };

    case 'editing':
      return {
        primary: formatExpressionForDisplay(state.expression),
        secondary: null,
        isError: false,
        announcement: '',
      };

    case 'result': {
      const expression = formatExpressionForDisplay(state.expression);
      return {
        primary: state.result ?? '0',
        secondary: expression,
        isError: false,
        announcement: `${expression} equals ${state.result ?? ''}`,
      };
    }

    case 'error':
      return {
        primary: formatExpressionForDisplay(state.expression) || '0',
        secondary: null,
        isError: true,
        announcement: state.errorMessage ?? 'This calculation is not valid.',
      };
  }
}
