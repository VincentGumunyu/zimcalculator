'use client';

import { keyId, resolveScientificOperation, SCIENTIFIC_ROWS } from '@/features/calculator/model';
import type { CalculatorKey } from '@/features/calculator/model';

export interface CalculatorFunctionPadProps {
  /** Whether the "2nd" layer is showing the inverse functions. */
  readonly second: boolean;
  readonly onKey: (key: CalculatorKey) => void;
  /** Disables the pad, e.g. while a modal panel owns the screen. */
  readonly disabled?: boolean;
}

/**
 * The scientific pad.
 *
 * Laid out as data rather than markup, so the "2nd" layer is a different
 * reading of the same buttons instead of a second set of them. The keys are
 * clay, which is what tells them apart from the white digits underneath.
 */
export function CalculatorFunctionPad({ second, onKey, disabled = false }: CalculatorFunctionPadProps) {
  return (
    <div
      role="group"
      aria-label="Scientific functions"
      aria-disabled={disabled}
      className="grid grid-cols-6 gap-1.5 sm:gap-2"
    >
      {SCIENTIFIC_ROWS.map((row, rowIndex) => (
        <div key={rowIndex} className="contents">
          {row.map((definition) => {
            const resolved = resolveScientificOperation(definition, second);
            // The button keeps its identity when the layer changes; only the
            // operation it performs is different.
            const id = keyId({ type: 'scientific', operation: definition.operation });

            return (
              <button
                key={definition.operation}
                type="button"
                disabled={disabled}
                // The glyph alone is ambiguous for screen readers, so an
                // explicit name is always supplied.
                aria-label={resolved.ariaLabel}
                data-testid={id}
                onClick={() => onKey({ type: 'scientific', operation: resolved.operation })}
                className="flex min-h-11 select-none items-center justify-center rounded-2xl bg-app-accent px-1 text-sm font-semibold text-app-accent-on shadow-app-card transition-colors hover:bg-app-accent-strong active:scale-[0.98] disabled:opacity-50"
              >
                <span aria-hidden="true">{resolved.label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
