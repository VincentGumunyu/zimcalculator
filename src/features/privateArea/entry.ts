import type { CalculatorKey, CalculatorState } from '@/features/calculator/model';
import { isValidPin, ENROLLMENT_CONFIRM_WINDOW_MS } from './types';

/**
 * Recognises the private-area gesture on the keypad.
 *
 * The gesture is "type your code, then press =", and the whole design rests on
 * one property: **a wrong code must be indistinguishable from doing arithmetic**.
 * `4821=` is a perfectly ordinary calculation that shows `4,821`, so someone
 * watching, or someone who picks up the phone and types a guess, learns nothing
 * from the screen. Everything in this module is therefore pure, silent and free
 * of storage access; it only reports what it saw.
 */

export type EntryDecision =
  | { readonly kind: 'ignore' }
  | {
      readonly kind: 'attempt';
      /** The digits the user just completed with `=`. */
      readonly pin: string;
      /**
       * True when this is the same code, entered deliberately for the second
       * time inside the enrollment window. Only ever used to *create* a code,
       * never to unlock.
       */
      readonly confirmsPrevious: boolean;
    };

export const IGNORE_ENTRY: EntryDecision = { kind: 'ignore' };

/**
 * Reads a completed code out of the calculator state.
 *
 * Returns `null` unless the last `=` was pressed on a bare number of an
 * accepted length. Requiring a bare number is what keeps every real
 * calculation out of the gesture: `5+1234=` and `12.5=` can never be mistaken
 * for an attempt.
 */
export function readPinCandidate(state: CalculatorState): string | null {
  if (state.phase !== 'result') {
    return null;
  }
  // `expression` rather than `resultValue`: the expression is exactly the
  // digits that were typed, while a formatted result carries digit grouping.
  return isValidPin(state.expression) ? state.expression : null;
}

export interface PinEntryTracker {
  /**
   * Observes one key press and reports what the caller should do about it.
   *
   * `at` is a millisecond timestamp supplied by the caller, which keeps this
   * function pure and lets tests drive the enrollment window directly.
   */
  press(key: CalculatorKey, state: CalculatorState, at: number): EntryDecision;
  /** Forgets any recorded attempt. Called after the area opens or is left. */
  reset(): void;
}

export function createPinEntryTracker(): PinEntryTracker {
  let lastAttempt: { readonly pin: string; readonly at: number } | null = null;
  // Typing since the previous attempt is what separates "I entered my code
  // again" from "I pressed = twice to repeat the last answer".
  let typedSinceAttempt = false;

  return {
    press(key: CalculatorKey, state: CalculatorState, at: number): EntryDecision {
      if (key.type !== 'equals') {
        typedSinceAttempt = true;
        return IGNORE_ENTRY;
      }

      const pin = readPinCandidate(state);
      if (pin === null) {
        // A calculation, or a code of the wrong length. Either way the run of
        // attempts is broken, so a later entry cannot confirm an earlier one.
        lastAttempt = null;
        typedSinceAttempt = false;
        return IGNORE_ENTRY;
      }

      if (!typedSinceAttempt) {
        // `1234=` followed by another `=` only repeats the last evaluation. It
        // is not a second entry of the code, so it must never create one.
        return IGNORE_ENTRY;
      }
      typedSinceAttempt = false;

      const confirmsPrevious =
        lastAttempt !== null &&
        lastAttempt.pin === pin &&
        at - lastAttempt.at <= ENROLLMENT_CONFIRM_WINDOW_MS;

      lastAttempt = { pin, at };

      return { kind: 'attempt', pin, confirmsPrevious };
    },

    reset(): void {
      lastAttempt = null;
      typedSinceAttempt = false;
    },
  };
}
