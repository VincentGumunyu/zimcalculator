import { describe, expect, it } from 'vitest';
import type { OperatorSymbol } from '@/features/calculator/engine';
import {
  applyKey,
  initialCalculatorState,
  type CalculatorKey,
  type CalculatorState,
  type Digit,
} from '@/features/calculator/model';
import {
  ENROLLMENT_CONFIRM_WINDOW_MS,
  NEW_PIN_MIN_LENGTH,
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  createPinEntryTracker,
  isValidNewPin,
  isValidPin,
  readPinCandidate,
  type EntryDecision,
  type PinEntryTracker,
} from '@/features/privateArea';

/**
 * The private-area gesture.
 *
 * One promise is under test here: entering a code is indistinguishable from
 * using the calculator. Nothing below renders anything or touches storage, so a
 * regression shows up as a plain assertion instead of as a screen that behaves
 * oddly for somebody whose safety depends on it.
 */

function keys(input: string): CalculatorKey[] {
  return [...input].map((character) => {
    if (character >= '0' && character <= '9') {
      return { type: 'digit', digit: character as Digit } satisfies CalculatorKey;
    }
    switch (character) {
      case '=':
        return { type: 'equals' } satisfies CalculatorKey;
      case '.':
        return { type: 'decimal' } satisfies CalculatorKey;
      case '%':
        return { type: 'percent' } satisfies CalculatorKey;
      case '~':
        return { type: 'sign' } satisfies CalculatorKey;
      case '+':
      case '-':
      case '×':
      case '÷':
        return {
          type: 'operator',
          operator: character as OperatorSymbol,
        } satisfies CalculatorKey;
      default:
        throw new Error(`Unsupported test character: ${character}`);
    }
  });
}

function stateAfter(input: string): CalculatorState {
  let state = initialCalculatorState;
  for (const key of keys(input)) {
    state = applyKey(state, key).state;
  }
  return state;
}

/**
 * Replays input through a tracker, giving each `=` the next timestamp from
 * `times`. Timestamps are supplied by the caller in production too, which is
 * what makes the enrollment window testable without waiting for it.
 */
function replay(
  input: string,
  times: readonly number[] = [],
): { decisions: EntryDecision[]; tracker: PinEntryTracker } {
  const tracker = createPinEntryTracker();
  const decisions: EntryDecision[] = [];
  let state = initialCalculatorState;
  let equalsCount = 0;

  for (const key of keys(input)) {
    state = applyKey(state, key).state;
    const at = key.type === 'equals' ? (times[equalsCount] ?? 0) : 0;
    if (key.type === 'equals') {
      equalsCount += 1;
    }
    decisions.push(tracker.press(key, state, at));
  }

  return { decisions, tracker };
}

function finalDecision(input: string, times: readonly number[] = []): EntryDecision {
  const last = replay(input, times).decisions.at(-1);
  if (last === undefined) {
    throw new Error(`"${input}" produced no decisions.`);
  }
  return last;
}

function attemptCount(input: string): number {
  return replay(input).decisions.filter((decision) => decision.kind === 'attempt').length;
}

describe('readPinCandidate', () => {
  it('reads the digits of a bare number finished with equals', () => {
    expect(readPinCandidate(stateAfter('4821='))).toBe('4821');
  });

  it('accepts both ends of the accepted range and nothing outside it', () => {
    const shortest = '1234';
    const longest = '123456789012';
    expect(shortest.length).toBe(PIN_MIN_LENGTH);
    expect(longest.length).toBe(PIN_MAX_LENGTH);

    expect(readPinCandidate(stateAfter(`${shortest}=`))).toBe(shortest);
    expect(readPinCandidate(stateAfter(`${longest}=`))).toBe(longest);

    expect(readPinCandidate(stateAfter('123='))).toBeNull();
    expect(readPinCandidate(stateAfter('1234567890123='))).toBeNull();
    expect(isValidPin(shortest)).toBe(true);
    expect(isValidPin(longest)).toBe(true);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234567890123')).toBe(false);
    expect(isValidPin('12a4')).toBe(false);
  });

  it('requires 6 to 12 digits for new PINs while keeping 4-digit PINs valid for unlock', () => {
    expect(NEW_PIN_MIN_LENGTH).toBe(6);
    expect(PIN_MAX_LENGTH).toBe(12);
    expect(isValidPin('4821')).toBe(true);
    expect(isValidNewPin('4821')).toBe(false);
    expect(isValidNewPin('48219')).toBe(false);
    expect(isValidNewPin('482193')).toBe(true);
    expect(isValidNewPin('123456789012')).toBe(true);
    expect(isValidNewPin('1234567890123')).toBe(false);
    expect(isValidNewPin('48219a')).toBe(false);
  });

  it('ignores every ordinary calculation', () => {
    for (const input of ['2+3=', '5×1234=', '12.34=', '1234%=', '~1234=', '0÷1234=', '4821+0=']) {
      expect(readPinCandidate(stateAfter(input))).toBeNull();
    }
  });

  it('is not read while a number is still being typed', () => {
    expect(stateAfter('4821').phase).toBe('editing');
    expect(readPinCandidate(stateAfter('4821'))).toBeNull();
  });

  it('drops a leading zero, so a code can never start with one', () => {
    // The keypad replaces a lone leading zero instead of building "04821", so an
    // entry of 04821 is the code 4821 by the time it is read.
    expect(readPinCandidate(stateAfter('04821='))).toBe('4821');
  });
});

describe('createPinEntryTracker', () => {
  it('never confirms a first attempt', () => {
    expect(finalDecision('4821=')).toEqual({
      kind: 'attempt',
      pin: '4821',
      confirmsPrevious: false,
    });
  });

  it('confirms a deliberate second entry of the same code inside the window', () => {
    const decision = finalDecision('4821=4821=', [0, ENROLLMENT_CONFIRM_WINDOW_MS]);
    expect(decision).toEqual({ kind: 'attempt', pin: '4821', confirmsPrevious: true });
  });

  it('does not confirm a different code', () => {
    expect(finalDecision('4821=1234=')).toMatchObject({ confirmsPrevious: false });
  });

  it('does not confirm a match made after the window has closed', () => {
    expect(finalDecision('4821=4821=', [0, ENROLLMENT_CONFIRM_WINDOW_MS + 1])).toMatchObject({
      confirmsPrevious: false,
    });
  });

  it('treats a repeated equals as a repeated calculation, not a second entry', () => {
    // "4821=" then "=" again only repeats the answer. Accepting that as a
    // confirmation would let one number, typed once, create a code.
    expect(finalDecision('4821==')).toEqual({ kind: 'ignore' });
    expect(attemptCount('4821==')).toBe(1);
  });

  it('breaks the run when anything else is entered in between', () => {
    // Two identical numbers separated by a calculation are two separate
    // entries, not a confirmation of the first.
    expect(finalDecision('4821=2+3=4821=')).toMatchObject({ confirmsPrevious: false });
    expect(finalDecision('4821=5=4821=')).toMatchObject({ confirmsPrevious: false });
  });

  it('starts fresh after reset', () => {
    const { tracker } = replay('4821=');
    tracker.reset();

    let state = initialCalculatorState;
    for (const key of keys('4821=')) {
      state = applyKey(state, key).state;
      const decision = tracker.press(key, state, 1);
      if (key.type === 'equals') {
        expect(decision).toMatchObject({ kind: 'attempt', confirmsPrevious: false });
      }
    }
  });

  it('reports nothing at all for keys that are not equals', () => {
    expect(replay('4821').decisions.every((decision) => decision.kind === 'ignore')).toBe(true);
  });
});

