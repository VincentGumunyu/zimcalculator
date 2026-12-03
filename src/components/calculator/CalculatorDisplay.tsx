'use client';

import type { CalculatorDisplayModel } from '@/features/calculator/model';
import { classNames } from '@/lib/utils';

export interface CalculatorDisplayProps {
  readonly display: CalculatorDisplayModel;
}

/**
 * The result surface.
 *
 * Two details are deliberate: the digits use tabular figures so the number does
 * not jitter as it is typed, and the whole thing is one long, wrapping block
 * rather than a typed-along window (a neat solution on paper, but truncating a
 * number the user typed is worse than wrapping it).
 */
export function CalculatorDisplay({ display }: CalculatorDisplayProps) {
  return (
    <div className="app-calculator-display rounded-3xl border border-app-border bg-app-surface px-4 py-4 shadow-app-card sm:px-5 sm:py-5">
      <div className="app-calculator-display-body flex min-h-[5.5rem] flex-col items-end justify-end gap-1 sm:min-h-[6.5rem]">
        <span
          aria-hidden="true"
          className="min-h-5 w-full truncate text-right text-sm text-app-secondary"
        >
          {display.secondary ?? ''}
        </span>
        <span
          data-testid="calculator-display"
          className={classNames(
            'w-full break-all text-right font-light tabular-nums',
            display.isError ? 'text-app-danger' : 'text-app-text',
            display.primary.length > 12
              ? 'text-3xl sm:text-4xl'
              : 'text-4xl leading-tight sm:text-5xl',
          )}
        >
          {display.primary}
        </span>
      </div>

      {/*
        One polite live region for the whole screen. It announces a completed
        calculation once, instead of every intermediate keystroke.
      */}
      <p role="status" aria-live="polite" className="sr-only">
        {display.announcement}
      </p>
    </div>
  );
}
