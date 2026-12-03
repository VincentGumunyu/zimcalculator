import { describe, expect, it } from 'vitest';
import { evaluateExpression, type EvaluationResult } from '@/features/calculator/engine';
import { readPinCandidate } from '@/features/privateArea';
import {
  applyKey,
  initialCalculatorState,
  keyId,
  resolveScientificOperation,
  SCIENTIFIC_ROWS,
  type CalculatorKey,
  type CalculatorState,
  type ScientificOperation,
} from '@/features/calculator/model';
import type { AngleMode } from '@/types';

/**
 * The scientific calculator.
 *
 * The engine is checked on its own, because every function, constant and
 * bracket is a promise the interface makes to the user; the model is checked
 * afterwards, because a keypad that inserts the wrong text would make a
 * correct engine unreachable.
 */

function success(expression: string, angleMode: AngleMode = 'deg'): number {
  const result: EvaluationResult = evaluateExpression(expression, { angleMode });
  if (!result.ok) {
    throw new Error(
      `Expected "${expression}" to evaluate but it failed with ${result.code}: ${result.message}`,
    );
  }
  return result.value;
}

function failure(expression: string, angleMode: AngleMode = 'deg') {
  const result = evaluateExpression(expression, { angleMode });
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected a failure result.');
  }
  return result;
}

function run(keys: readonly CalculatorKey[]): CalculatorState {
  let state = initialCalculatorState;
  for (const key of keys) {
    state = applyKey(state, key).state;
  }
  return state;
}

function press(operation: ScientificOperation): CalculatorKey {
  return { type: 'scientific', operation };
}

function digits(text: string): CalculatorKey[] {
  return [...text].map((character) => ({
    type: 'digit',
    digit: character,
  }) as CalculatorKey);
}

describe('engine - trigonometric functions', () => {
  it('reads angles in degrees by default', () => {
    expect(success('sin(30)')).toBeCloseTo(0.5, 12);
    expect(success('cos(60)')).toBeCloseTo(0.5, 12);
    expect(success('tan(45)')).toBeCloseTo(1, 12);
  });

  it('reads angles in radians when asked to', () => {
    expect(success('sin(0)', 'rad')).toBe(0);
    expect(success('sin(π/2)', 'rad')).toBeCloseTo(1, 12);
    // The same expression means something else in each unit.
    expect(success('sin(30)', 'rad')).not.toBeCloseTo(0.5, 6);
  });

  it('returns inverse angles in the unit that was asked for', () => {
    expect(success('asin(0.5)')).toBeCloseTo(30, 10);
    expect(success('acos(0.5)')).toBeCloseTo(60, 10);
    expect(success('atan(1)')).toBeCloseTo(45, 10);
    expect(success('asin(0.5)', 'rad')).toBeCloseTo(Math.PI / 6, 12);
  });

  it('refuses angles that have no answer', () => {
    expect(failure('tan(90)').code).toBe('OUT_OF_DOMAIN');
    expect(failure('asin(2)').code).toBe('OUT_OF_DOMAIN');
    expect(failure('acos(2)').code).toBe('OUT_OF_DOMAIN');
  });
});

describe('engine - logarithms, roots and powers', () => {
  it('evaluates log and ln', () => {
    expect(success('log(100)')).toBeCloseTo(2, 12);
    expect(success('log(1000)')).toBeCloseTo(3, 12);
    expect(success('ln(e)')).toBeCloseTo(1, 12);
  });

  it('refuses a logarithm of a number that has none', () => {
    expect(failure('log(0)').code).toBe('OUT_OF_DOMAIN');
    expect(failure('ln(-1)').code).toBe('OUT_OF_DOMAIN');
  });

  it('evaluates square roots, squares and cubes', () => {
    expect(success('√(9)')).toBe(3);
    expect(success('√(2)')).toBeCloseTo(Math.SQRT2, 12);
    expect(success('9²')).toBe(81);
    expect(success('9³')).toBe(729);
    expect(success('∛(27)')).toBe(3);
  });

  it('refuses the square root of a negative number', () => {
    expect(failure('√(-1)').code).toBe('OUT_OF_DOMAIN');
  });

  it('evaluates the power operator from the right', () => {
    expect(success('2^3')).toBe(8);
    expect(success('2^3^2')).toBe(512);
    expect(success('2^(1/2)')).toBeCloseTo(Math.SQRT2, 12);
    expect(success('5×2^3')).toBe(40);
  });

  it('binds a leading minus looser than the power', () => {
    expect(success('-2^2')).toBe(-4);
    expect(success('2^-2')).toBe(0.25);
  });
});

describe('engine - constants and brackets', () => {
  it('knows pi and e', () => {
    expect(success('π')).toBeCloseTo(Math.PI, 12);
    expect(success('e')).toBeCloseTo(Math.E, 12);
    expect(success('π×2')).toBeCloseTo(2 * Math.PI, 12);
  });

  it('groups with brackets', () => {
    expect(success('(2+3)×4')).toBe(20);
    expect(success('2×(3+4)')).toBe(14);
    expect(success('((1+2)×3)')).toBe(9);
  });

  it('closes a bracket the user left open', () => {
    // The keypad inserts the opening bracket, so the closing one is usually
    // still missing when the user presses "=".
    expect(success('sin(30')).toBeCloseTo(0.5, 12);
    expect(success('(2+3')).toBe(5);
  });

  it('reports a bracket that was never opened', () => {
    expect(failure('2+3)').code).toBe('INVALID_EXPRESSION');
  });

  it('evaluates the whole example from the brief', () => {
    expect(success('sin(30)+2^2')).toBeCloseTo(4.5, 12);
  });
});

describe('engine - safety of the scientific additions', () => {
  it('still refuses anything that is not a number, a function or an operator', () => {
    expect(failure('alert(1)').code).toBe('INVALID_EXPRESSION');
    expect(failure('sin;return 1').code).toBe('INVALID_EXPRESSION');
    expect(failure('__proto__').code).toBe('INVALID_EXPRESSION');
    expect(failure('constructor').code).toBe('INVALID_EXPRESSION');
  });

  it('refuses a function it does not know', () => {
    const result = failure('frobnicate(2)');
    expect(result.message).toContain('frobnicate');
  });

  it('asks for brackets when a function has none', () => {
    const result = failure('sin30');
    expect(result.code).toBe('INVALID_EXPRESSION');
  });
});

describe('model - the scientific keypad', () => {
  it('inserts a function with its opening bracket', () => {
    expect(run([press('sin')]).expression).toBe('sin(');
    expect(run([press('sqrt')]).expression).toBe('√(');
    expect(run([press('log')]).expression).toBe('log(');
  });

  it('inserts constants and postfix operators', () => {
    expect(run([press('pi')]).expression).toBe('π');
    expect(run([press('e')]).expression).toBe('e');
    expect(run([press('square')]).expression).toBe('');
    expect(run([...digits('5'), press('square')]).expression).toBe('5²');
    expect(run([...digits('5'), press('cube')]).expression).toBe('5³');
    expect(run([...digits('5'), press('power')]).expression).toBe('5^');
  });

  it('multiplies by what follows a value', () => {
    expect(run([...digits('5'), press('sin')]).expression).toBe('5×sin(');
    expect(run([press('pi'), ...digits('2')]).expression).toBe('π×2');
  });

  it('only closes a bracket that was opened', () => {
    expect(run([press('close-bracket')]).expression).toBe('');
    expect(run([press('open-bracket'), press('close-bracket')]).expression).toBe('()');
  });

  it('evaluates a whole calculation entered on the scientific pad', () => {
    const state = run([
      press('sin'),
      ...digits('30'),
      { type: 'operator', operator: '+' },
      ...digits('2'),
      press('power'),
      ...digits('2'),
      { type: 'equals' },
    ]);

    expect(state.phase).toBe('result');
    expect(state.result).toBe('4.5');
    // The closing bracket is added, so the expression on screen is complete.
    expect(state.expression).toBe('sin(30)+2^2');
  });

  it('toggles between degrees and radians', () => {
    const degrees = run([{ type: 'angle-mode' }]);
    expect(degrees.angleMode).toBe('rad');
    expect(run([{ type: 'angle-mode' }, { type: 'angle-mode' }]).angleMode).toBe('deg');
  });

  it('keeps the angle unit across a calculation', () => {
    const state = run([
      { type: 'angle-mode' },
      press('sin'),
      ...digits('0'),
      { type: 'equals' },
    ]);

    expect(state.angleMode).toBe('rad');
    expect(state.result).toBe('0');
  });

  it('keeps the angle unit when the calculation is cleared', () => {
    const state = run([{ type: 'angle-mode' }, { type: 'clear' }]);
    expect(state.angleMode).toBe('rad');
    expect(state.expression).toBe('');
  });
});

describe('model - the scientific pad layout', () => {
  it('offers every function the engine understands', () => {
    const operations = SCIENTIFIC_ROWS.flat().map((definition) => definition.operation);
    expect(operations).toEqual(
      expect.arrayContaining([
        'sin',
        'cos',
        'tan',
        'sqrt',
        'log',
        'ln',
        'square',
        'power',
        'pi',
        'e',
        'open-bracket',
        'close-bracket',
      ]),
    );
  });

  it('swaps in the inverse functions on the second layer', () => {
    const definition = SCIENTIFIC_ROWS[0]?.[0];
    expect(definition).toBeDefined();
    if (definition === undefined) {
      return;
    }

    expect(resolveScientificOperation(definition, false).operation).toBe('sin');
    expect(resolveScientificOperation(definition, true).operation).toBe('asin');
    expect(resolveScientificOperation(definition, true).label).toBe('sin⁻¹');
  });

  it('gives every key a stable identifier', () => {
    expect(keyId(press('sin'))).toBe('scientific-sin');
    expect(keyId({ type: 'angle-mode' })).toBe('angle-mode');
  });
});

describe('the scientific pad and the private area', () => {
  it('never turns a calculation into a code', () => {
    // The private area opens when a bare number of four to eight digits is
    // entered twice. A scientific expression has to stay a calculation.
    const state = run([
      press('sin'),
      ...digits('1234'),
      { type: 'equals' },
    ]);

    expect(readPinCandidate(state)).toBeNull();
  });

  it('still lets a bare number be read as a code', () => {
    const state = run([...digits('1234'), { type: 'equals' }]);
    expect(readPinCandidate(state)).toBe('1234');
  });
});
