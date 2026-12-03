'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrashIcon } from '@/components/ui/icons';
import { formatExpressionForDisplay } from '@/features/calculator/engine';
import type { CalculatorHistoryEntry } from '@/types';

export interface HistoryPanelProps {
  readonly entries: readonly CalculatorHistoryEntry[];
  readonly onUseEntry: (entry: CalculatorHistoryEntry) => void;
  readonly onClear: () => void;
  readonly isPersistent: boolean;
}

/**
 * Recent calculations.
 *
 * Tapping an entry recalls its result so the user can keep calculating from it.
 * Clearing is a two-step action: history may be the only record of a number the
 * user needed, so a single stray tap must not destroy it.
 */
export function HistoryPanel({ entries, onUseEntry, onClear, isPersistent }: HistoryPanelProps) {
  const [confirmingClear, setConfirmingClear] = useState(false);

  return (
    <div className="flex h-full flex-col gap-3">
      {isPersistent ? null : (
        <p className="rounded-2xl border border-app-border bg-app-surface-muted px-3 py-2 text-xs text-app-secondary">
          This browser is not saving data, so history will be lost when the tab closes.
        </p>
      )}

      {entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-app-secondary">
          No calculations yet. Your finished sums will appear here.
        </p>
      ) : (
        <>
          <ul data-testid="history-list" className="flex flex-col gap-2">
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onUseEntry(entry)}
                  className="w-full rounded-2xl border border-app-border bg-app-surface px-3 py-2 text-right transition-colors hover:bg-app-surface-muted"
                >
                  <span className="block truncate text-xs text-app-secondary">
                    {formatExpressionForDisplay(entry.expression)} =
                  </span>
                  <span className="block truncate text-lg font-medium tabular-nums text-app-text">
                    {entry.result}
                  </span>
                  <span className="sr-only">Use this result</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-auto pt-2">
            {confirmingClear ? (
              <div className="flex flex-col gap-2 rounded-2xl border border-app-border bg-app-surface-muted p-3">
                <p className="text-sm text-app-text">Clear the whole history?</p>
                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    className="flex-1"
                    onClick={() => {
                      setConfirmingClear(false);
                      onClear();
                    }}
                  >
                    Clear history
                  </Button>
                  <Button className="flex-1" onClick={() => setConfirmingClear(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="ghost"
                fullWidth
                onClick={() => setConfirmingClear(true)}
                data-testid="history-clear"
              >
                <TrashIcon className="h-4 w-4" />
                Clear history
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
