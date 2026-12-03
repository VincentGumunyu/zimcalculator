import { describe, expect, it } from 'vitest';
import type { OperatorSymbol } from '@/features/calculator/engine';
import {
  applyKey,
  calculatorKeyFromEvent,
  findRepeatOperation,
  initialCalculatorState,
  keyId,
  selectDisplay,
  type CalculatorKey,
  type CalculatorState,
  type Digit,
} from '@/features/calculator/model';

/**
 * Compresses a readable expression into key presses, so a test reads like the
 * sequence a user actually performs: `2+3×4=` is four digits and two operators.
 *
 * `~` toggles the sign and `<` is the delete key.
 */
function keys(input: string): CalculatorKey[] {
  return [...input].map((character) => {
    if (character >= '0' && character <= '9') {
      return { type: 'digit', digit: character as Digit } satisfies CalculatorKey;
    }
    switch (character) {
      case '.':
        return { type: 'decimal' } satisfies CalculatorKey;
      case '%':
        return { type: 'percent' } satisfies CalculatorKey;
      case '+':
      case '-':
      case '×':
      case '÷':
        return {
          type: 'operator',
          operator: character as OperatorSymbol,
        } satisfies CalculatorKey;
      case '=':
        return { type: 'equals' } satisfies CalculatorKey;
      case 'C':
        return { type: 'clear' } satisfies CalculatorKey;
      case '<':
        return { type: 'delete' } satisfies CalculatorKey;
      case '~':
        return { type: 'sign' } satisfies CalculatorKey;
      default:
        throw new Error(`Unsupported test character: ${character}`);
    }
  });
}

function run(input: string): { state: CalculatorState; effectCount: number } {
  let state = initialCalculatorState;
  let effectCount = 0;
  for (const key of keys(input)) {
    const outcome = applyKey(state, key);
    state = outcome.state;
    effectCount += outcome.effects.length;
  }
  return { state, effectCount };
}

function expressionAfter(input: string): string {
  return run(input).state.expression;
}

describe('applyKey - entering numbers', () => {
  it('builds up a multi-digit number', () => {
    expect(run('1234').state).toMatchObject({ expression: '1234', phase: 'editing' });
  });

  it('replaces a leading zero instead of accumulating zeros', () => {
    expect(expressionAfter('00')).toBe('0');
    expect(expressionAfter('05')).toBe('5');
    expect(expressionAfter('1+05')).toBe('1+5');
  });

  it('starts a decimal number from a bare decimal point', () => {
    expect(expressionAfter('.')).toBe('0.');
    expect(expressionAfter('.5')).toBe('0.5');
  });

  it('allows only one decimal point per number', () => {
    expect(expressionAfter('1.2.')).toBe('1.2');
    expect(expressionAfter('1.2.3')).toBe('1.23');
  });

  it('starts a new number after an operator', () => {
    expect(expressionAfter('5+')).toBe('5+');
    expect(expressionAfter('5+.')).toBe('5+0.');
  });
});

describe('applyKey - operators', () => {
  it('ignores an operator that cannot start an expression, except minus', () => {
    expect(expressionAfter('+')).toBe('');
    expect(expressionAfter('×')).toBe('');
    expect(expressionAfter('÷')).toBe('');
    expect(expressionAfter('-')).toBe('-');
  });

  it('replaces a repeated operator instead of stacking it', () => {
    expect(expressionAfter('5+×')).toBe('5×');
    expect(expressionAfter('5+÷')).toBe('5÷');
    expect(expressionAfter('5+-')).toBe('5-');
  });

  it('allows a negative operand after multiply or divide', () => {
    expect(expressionAfter('5×-')).toBe('5×-');
    expect(expressionAfter('5÷-')).toBe('5÷-');
    expect(expressionAfter('5×-2')).toBe('5×-2');
  });
});

describe('applyKey - percent and sign', () => {
  it('appends a percent only after a digit or decimal point', () => {
    expect(expressionAfter('50%')).toBe('50%');
    expect(expressionAfter('5+%')).toBe('5+');
    expect(expressionAfter('%')).toBe('');
    expect(expressionAfter('50%%')).toBe('50%');
  });

  it('toggles the sign of the current operand', () => {
    expect(expressionAfter('5~')).toBe('-5');
    expect(expressionAfter('5~~')).toBe('5');
    expect(expressionAfter('1+2~')).toBe('1+-2');
    expect(expressionAfter('1+2~~')).toBe('1+2');
  });

  it('starts a negative operand after an operator and toggles it back', () => {
    expect(expressionAfter('5+~')).toBe('5+-');
    expect(expressionAfter('5+~~')).toBe('5+');
  });
});

describe('applyKey - delete and clear', () => {
  it('removes the last character', () => {
    expect(expressionAfter('123<')).toBe('12');
    expect(expressionAfter('1+<<')).toBe('');
  });

  it('clears everything', () => {
    expect(run('12+34C').state).toEqual(initialCalculatorState);
  });

  it('continues calculating from a result', () => {
    const { state } = run('2+3=×');
    expect(state.phase).toBe('editing');
    expect(state.expression).toBe('5×');
  });
});

describe('applyKey - equals', () => {
  it('evaluates with correct operator precedence', () => {
    const { state, effectCount } = run('2+3×4=');
    expect(state.phase).toBe('result');
    expect(state.result).toBe('14');
    expect(state.resultValue).toBe('14');
    expect(state.expression).toBe('2+3×4');
    expect(effectCount).toBe(1);
  });

  it('records exactly one history effect, only for equals', () => {
    expect(run('2+3×4').effectCount).toBe(0);
    expect(run('2+3×4=').effectCount).toBe(1);
    expect(run('2+3×4==').effectCount).toBe(2);
    expect(run('2+3×4=C').effectCount).toBe(1);
  });

  it('repeats the last operation on further presses, like a physical calculator', () => {
    expect(run('2+3=').state.result).toBe('5');
    expect(run('2+3==').state.result).toBe('8');
    expect(run('2+3===').state.result).toBe('11');
    expect(run('2+3===').state.expression).toBe('8+3');
  });

  it('does nothing on an empty or failed calculation', () => {
    expect(run('=').state).toEqual(initialCalculatorState);
    const failed = run('5÷0==').state;
    expect(failed.phase).toBe('error');
  });

  it('carries the result into the next calculation', () => {
    const { state } = run('2+3=×2=');
    expect(state.expression).toBe('5×2');
    expect(state.result).toBe('10');
  });

  it('starts a fresh calculation when a digit follows a result', () => {
    const { state } = run('2+3=7');
    expect(state.phase).toBe('editing');
    expect(state.expression).toBe('7');
    expect(state.result).toBeNull();
  });

  it('describes a failed calculation with a readable message', () => {
    const { state } = run('5÷0=');
    expect(state.phase).toBe('error');
    expect(state.errorCode).toBe('DIVISION_BY_ZERO');
    expect(state.errorMessage).toBe('Cannot divide by zero.');
    expect(state.result).toBeNull();
    expect(state.repeat).toBeNull();
  });

  it('recovers from an error when the user starts typing again', () => {
    const { state } = run('5÷0=7');
    expect(state.phase).toBe('editing');
    expect(state.expression).toBe('7');
    expect(state.errorMessage).toBeNull();
  });

  it('steps back into the failed expression when delete is pressed', () => {
    const { state } = run('5÷0=<');
    expect(state.phase).toBe('editing');
    expect(state.expression).toBe('5÷');
  });
});

describe('findRepeatOperation', () => {
  it('finds the trailing binary operation', () => {
    expect(findRepeatOperation('2+3')).toEqual({ operator: '+', operand: '3' });
    expect(findRepeatOperation('10-2.5')).toEqual({ operator: '-', operand: '2.5' });
    expect(findRepeatOperation('200×10%')).toEqual({ operator: '×', operand: '10%' });
  });
});

describe('selectDisplay', () => {
  it('shows a plain zero before anything is entered', () => {
    expect(selectDisplay(initialCalculatorState)).toEqual({
      primary: '0',
      secondary: null,
      isError: false,
      announcement: '',
    });
  });

  it('groups the digits of the number being typed', () => {
    const display = selectDisplay(run('1234567').state);
    expect(display.primary).toBe('1,234,567');
    expect(display.secondary).toBeNull();
  });

  it('shows the result large and the expression beneath it', () => {
    const display = selectDisplay(run('2+3×4=').state);
    expect(display.primary).toBe('14');
    expect(display.secondary).toBe('2+3×4');
    expect(display.announcement).toBe('2+3×4 equals 14');
    expect(display.isError).toBe(false);
  });

  it('flags an error and announces why', () => {
    const display = selectDisplay(run('5÷0=').state);
    expect(display.isError).toBe(true);
    expect(display.announcement).toBe('Cannot divide by zero.');
  });

  it('stays silent while the user is still typing', () => {
    // Announcing every keystroke would make the screen unusable with a
    // screen reader, so the live region is only populated on a result.
    expect(selectDisplay(run('123').state).announcement).toBe('');
  });
});

describe('keyId', () => {
  it('produces a stable identifier for every key', () => {
    expect(keyId({ type: 'digit', digit: '7' })).toBe('digit-7');
    expect(keyId({ type: 'operator', operator: '÷' })).toBe('operator-÷');
    expect(keyId({ type: 'equals' })).toBe('equals');
    expect(keyId({ type: 'clear' })).toBe('clear');
  });
});

describe('calculatorKeyFromEvent', () => {
  it('maps digits and the decimal point', () => {
    expect(calculatorKeyFromEvent({ key: '7' })).toEqual({ type: 'digit', digit: '7' });
    expect(calculatorKeyFromEvent({ key: '.' })).toEqual({ type: 'decimal' });
    expect(calculatorKeyFromEvent({ key: ',' })).toEqual({ type: 'decimal' });
  });

  it('maps every operator spelling to the canonical symbol', () => {
    expect(calculatorKeyFromEvent({ key: '+' })).toEqual({ type: 'operator', operator: '+' });
    expect(calculatorKeyFromEvent({ key: '-' })).toEqual({ type: 'operator', operator: '-' });
    expect(calculatorKeyFromEvent({ key: '*' })).toEqual({ type: 'operator', operator: '×' });
    expect(calculatorKeyFromEvent({ key: 'x' })).toEqual({ type: 'operator', operator: '×' });
    expect(calculatorKeyFromEvent({ key: '/' })).toEqual({ type: 'operator', operator: '÷' });
  });

  it('maps enter, equals, backspace and escape', () => {
    expect(calculatorKeyFromEvent({ key: 'Enter' })).toEqual({ type: 'equals' });
    expect(calculatorKeyFromEvent({ key: '=' })).toEqual({ type: 'equals' });
    expect(calculatorKeyFromEvent({ key: 'Backspace' })).toEqual({ type: 'delete' });
    expect(calculatorKeyFromEvent({ key: 'Escape' })).toEqual({ type: 'clear' });
    expect(calculatorKeyFromEvent({ key: 'Delete' })).toEqual({ type: 'clear' });
  });

  it('maps the scientific shortcuts a desk calculator uses', () => {
    expect(calculatorKeyFromEvent({ key: '(' })).toEqual({
      type: 'scientific',
      operation: 'open-bracket',
    });
    expect(calculatorKeyFromEvent({ key: ')' })).toEqual({
      type: 'scientific',
      operation: 'close-bracket',
    });
    expect(calculatorKeyFromEvent({ key: '^' })).toEqual({ type: 'scientific', operation: 'power' });
    expect(calculatorKeyFromEvent({ key: 's' })).toEqual({ type: 'scientific', operation: 'sin' });
    expect(calculatorKeyFromEvent({ key: 'c' })).toEqual({ type: 'scientific', operation: 'cos' });
    expect(calculatorKeyFromEvent({ key: 't' })).toEqual({ type: 'scientific', operation: 'tan' });
    expect(calculatorKeyFromEvent({ key: 'r' })).toEqual({ type: 'scientific', operation: 'sqrt' });
    expect(calculatorKeyFromEvent({ key: 'l' })).toEqual({ type: 'scientific', operation: 'log' });
    expect(calculatorKeyFromEvent({ key: 'n' })).toEqual({ type: 'scientific', operation: 'ln' });
    expect(calculatorKeyFromEvent({ key: 'p' })).toEqual({ type: 'scientific', operation: 'pi' });
    expect(calculatorKeyFromEvent({ key: 'e' })).toEqual({ type: 'scientific', operation: 'e' });
  });

  it('ignores anything it does not own, so browser shortcuts keep working', () => {
    expect(calculatorKeyFromEvent({ key: 'Tab' })).toBeNull();
    expect(calculatorKeyFromEvent({ key: 'F5' })).toBeNull();
    expect(calculatorKeyFromEvent({ key: 'a' })).toBeNull();
    expect(calculatorKeyFromEvent({ key: 'c', ctrlKey: true })).toBeNull();
    expect(calculatorKeyFromEvent({ key: '7', metaKey: true })).toBeNull();
    expect(calculatorKeyFromEvent({ key: '7', altKey: true })).toBeNull();
  });
});
