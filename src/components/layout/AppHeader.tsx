'use client';

import type { ReactNode } from 'react';
import { IconButton } from '@/components/ui/Button';

export interface AppHeaderProps {
  readonly title?: string;
  readonly actions?: ReactNode;
}

/**
 * Top bar. It stays visually unrevealing: the same title on every screen, and
 * no indication that a private area exists. The plum band is only branding —
 * the mark beside the title is the app's one warm accent.
 */
export function AppHeader({ title = 'zimCalculator', actions }: AppHeaderProps) {
  return (
    <header className="pt-safe rounded-b-3xl bg-app-primary px-3 pb-3 text-app-primary-on shadow-app-header sm:px-4">
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-6 w-1.5 rounded-full bg-app-accent" />
          <h1 className="text-base font-semibold tracking-tight text-app-primary-on sm:text-lg">
            {title}
          </h1>
        </div>
        {actions === undefined ? null : <div className="flex items-center gap-1">{actions}</div>}
      </div>
    </header>
  );
}

export { IconButton };
