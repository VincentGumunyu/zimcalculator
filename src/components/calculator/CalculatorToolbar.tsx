'use client';

import type { AngleMode } from '@/types';
import { classNames } from '@/lib/utils';

export interface CalculatorToolbarProps {
  /** Whether the scientific pad is showing. */
  readonly scientific: boolean;
  /** Whether the "2nd" layer of the scientific pad is active. */
  readonly second: boolean;
  readonly angleMode: AngleMode;
  readonly onToggleScientific: () => void;
  readonly onToggleSecond: () => void;
  readonly onToggleAngleMode: () => void;
  /** Disables the controls, e.g. while a modal panel owns the screen. */
  readonly disabled?: boolean;
}

/**
 * The row above the keypad.
 *
 * It holds the three modes that change what the keys mean: the scientific pad
 * itself, the "2nd" layer, and whether angles are read in degrees or radians.
 * They are grouped on the right so the scientific pad can appear and
 * disappear without the row changing height.
 */
export function CalculatorToolbar({
  scientific,
  second,
  angleMode,
  onToggleScientific,
  onToggleSecond,
  onToggleAngleMode,
  disabled = false,
}: CalculatorToolbarProps) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggleScientific}
        aria-pressed={scientific}
        disabled={disabled}
        data-testid="toggle-scientific"
        className={classNames(
          'inline-flex min-h-11 items-center gap-2 rounded-2xl border px-3 text-sm font-medium transition-colors',
          'disabled:opacity-50',
          scientific
            ? 'border-transparent bg-app-primary text-app-primary-on shadow-app-card'
            : 'border-app-border bg-app-surface-muted text-app-secondary hover:text-app-text',
        )}
      >
        <span aria-hidden="true" className="font-mono text-xs font-semibold">
          fx
        </span>
        Scientific
      </button>

      {scientific ? (
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSecond}
            aria-pressed={second}
            disabled={disabled}
            data-testid="toggle-second"
            className={classNames(
              'inline-flex min-h-11 items-center rounded-2xl border px-3 text-sm font-medium transition-colors',
              'disabled:opacity-50',
              second
                ? 'border-transparent bg-app-accent text-app-accent-on shadow-app-card'
                : 'border-app-border bg-app-surface-muted text-app-secondary hover:text-app-text',
            )}
          >
            2nd
          </button>

          <button
            type="button"
            onClick={onToggleAngleMode}
            disabled={disabled}
            data-testid="toggle-angle-mode"
            aria-label={
              angleMode === 'deg'
                ? 'Angles are in degrees. Switch to radians.'
                : 'Angles are in radians. Switch to degrees.'
            }
            className={classNames(
              'inline-flex min-h-11 items-center rounded-2xl border border-app-border bg-app-surface-muted px-3',
              'font-mono text-xs font-semibold tracking-wide text-app-text transition-colors',
              'hover:bg-app-surface disabled:opacity-50',
            )}
          >
            {angleMode === 'deg' ? 'DEG' : 'RAD'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
