import type { ReactNode } from 'react';
import { classNames } from '@/lib/utils';

/**
 * The responsive shell shared by every private-area screen.
 *
 * On a phone each screen fills the width, stacked, exactly as it did before —
 * the shell only contributes the outer padding. From `md` up the stack is
 * centred in a bounded panel with a border, rounded corners and one soft shadow,
 * so a desktop window reads as a focused workspace rather than a stretched
 * phone layout.
 *
 * The panel is deliberately a plain block and not a scroll container: the
 * overlay around it keeps scrolling, and that is what allows each screen's own
 * header to stick to the top while the rest of the content passes underneath it.
 */
export function VaultPanel({
  children,
  wide = false,
}: {
  readonly children: ReactNode;
  /** Grid screens (evidence, help) take the wider bound so two columns breathe. */
  readonly wide?: boolean;
}) {
  return (
    <div className="flex min-h-[calc(100%-4rem)] flex-col px-3 pt-4 pb-6 sm:px-4 md:px-6 md:py-8">
      <div
        className={classNames(
          'mx-auto flex w-full max-w-md flex-1 flex-col gap-4 md:gap-5',
          'md:rounded-3xl md:border md:border-app-border md:bg-app-surface md:p-6 md:shadow-app-raised',
          wide ? 'md:max-w-4xl' : 'md:max-w-3xl',
        )}
      >
        {children}
      </div>
    </div>
  );
}
