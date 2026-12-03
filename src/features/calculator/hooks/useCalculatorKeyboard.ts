'use client';

import { useEffect } from 'react';
import { calculatorKeyFromEvent, type CalculatorKey } from '@/features/calculator/model';

export interface UseCalculatorKeyboardOptions {
  readonly onKey: (key: CalculatorKey) => void;
  /** Set to `false` while a modal panel owns the screen. */
  readonly enabled: boolean;
}

/**
 * Wires physical keyboard input to the calculator.
 *
 * Only keys the calculator actually owns are intercepted, so browser shortcuts
 * (Ctrl+C, F5, Tab) keep working. Typing inside a form control is ignored so
 * that a future note editor in the private area is unaffected.
 */
export function useCalculatorKeyboard({ onKey, enabled }: UseCalculatorKeyboardOptions): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) {
        return;
      }

      const key = calculatorKeyFromEvent({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
      });

      if (key === null) {
        return;
      }

      // Space and Enter would otherwise re-activate the focused key button and
      // fire the key twice.
      event.preventDefault();
      onKey(key);
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKey, enabled]);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    target.isContentEditable ||
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT'
  );
}
