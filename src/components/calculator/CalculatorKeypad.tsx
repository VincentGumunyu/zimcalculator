'use client';

import { keyId, type CalculatorKey, type KeypadButton, type KeyVariant } from '@/features/calculator/model';
import { KEYPAD_ROWS } from '@/features/calculator/model';
import { classNames } from '@/lib/utils';

/*
   Layered flat, in four steps: the digits are white tiles lifted off the warm
   page, the functions sit flush in sand, the operators carry the clay highlight,
   and the equals key is the one filled plum key on the pad.
*/
const VARIANTS: Record<KeyVariant, string> = {
  digit: 'border border-app-border bg-app-surface text-app-text shadow-app-card hover:bg-app-surface-muted',
  function: 'border border-app-border bg-app-surface-muted text-app-secondary hover:bg-app-surface',
  operator: 'border border-app-accent-soft bg-app-accent-soft text-app-accent-strong hover:opacity-90',
  equals:
    'border border-transparent bg-app-primary text-app-primary-on shadow-app-card hover:bg-app-primary-strong',
};

const TEXT_SIZES: Record<KeyVariant, string> = {
  digit: 'text-2xl',
  function: 'text-xl',
  operator: 'text-2xl',
  equals: 'text-2xl',
};

export interface CalculatorKeypadProps {
  readonly onKey: (key: CalculatorKey) => void;
  /** Disables the pad, e.g. while a modal panel owns the screen. */
  readonly disabled?: boolean;
}

/**
 * The keypad.
 *
 * Rendered from `KEYPAD_ROWS` so the layout is data, not duplicated markup, and
 * so a future landscape or scientific layout is a data change rather than a
 * rewrite. Every key is at least 56px tall and 4-columns wide, which is
 * comfortably above the 44px minimum tap target.
 */
export function CalculatorKeypad({ onKey, disabled = false }: CalculatorKeypadProps) {
  return (
    <div
      role="group"
      aria-label="Calculator keypad"
      aria-disabled={disabled}
      className="grid grid-cols-4 gap-2 sm:gap-3"
    >
      {KEYPAD_ROWS.map((row, rowIndex) => (
        <div key={rowIndex} className="contents">
          {row.map((button) => (
            <CalculatorKeyButton
              key={keyId(button.key)}
              button={button}
              disabled={disabled}
              onKey={onKey}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function CalculatorKeyButton({
  button,
  onKey,
  disabled,
}: {
  readonly button: KeypadButton;
  readonly onKey: (key: CalculatorKey) => void;
  readonly disabled: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      // The glyph alone is ambiguous for screen readers ("×" is read as "times"
      // or skipped entirely), so an explicit label is always supplied.
      aria-label={button.ariaLabel}
      data-testid={keyId(button.key)}
      onClick={() => onKey(button.key)}
      className={classNames(
        'app-calculator-key flex min-h-14 select-none items-center justify-center rounded-2xl font-medium transition-colors sm:min-h-16',
        'active:scale-[0.98] disabled:opacity-50',
        VARIANTS[button.variant],
        TEXT_SIZES[button.variant],
      )}
    >
      <span aria-hidden="true">{button.label}</span>
    </button>
  );
}
