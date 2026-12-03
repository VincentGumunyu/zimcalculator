'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import { IconButton } from './Button';

export interface BottomSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A dismissible panel that slides up from the bottom on phones and centres on
 * larger screens.
 *
 * Accessibility behaviour that matters here: the panel is a labelled modal
 * dialog, focus moves into it when it opens and returns to the control that
 * opened it when it closes, Escape closes it, and background scrolling is
 * locked while it is open.
 */
export function BottomSheet({ open, title, onClose, children }: BottomSheetProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Delay focus by one frame so the panel is mounted and painted first.
    const frame = window.requestAnimationFrame(() => panelRef.current?.focus());

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        // Stop the calculator's own key handler from treating Escape as "clear".
        event.stopPropagation();
        onClose();
      }
    }

    document.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label={`Close ${title}`}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/50"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-3xl border border-app-border bg-app-surface shadow-app-raised outline-none sm:rounded-3xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-app-border px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold text-app-text">
            {title}
          </h2>
          <IconButton onClick={onClose} aria-label={`Close ${title}`}>
            <CloseIcon />
          </IconButton>
        </header>
        <div className="flex-1 overflow-y-auto px-4 pb-safe pt-4 sm:pb-4">{children}</div>
      </div>
    </div>
  );
}
