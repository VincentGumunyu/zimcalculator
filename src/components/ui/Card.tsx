import type { ReactNode } from 'react';
import { classNames } from '@/lib/utils';

/**
 * A generic panel used for the calculator body, history and safety cards.
 *
 * Kept deliberately plain: a single surface colour, one border, one radius.
 */
export function Card({
  children,
  className,
  as: Element = 'div',
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly as?: 'div' | 'section' | 'article';
}) {
  return (
    <Element
      className={classNames(
        'rounded-2xl border border-app-border bg-app-surface p-4 shadow-app-card sm:p-5',
        className,
      )}
    >
      {children}
    </Element>
  );
}

export function CardHeading({
  children,
  id,
  level = 2,
}: {
  readonly children: ReactNode;
  readonly id?: string;
  readonly level?: 2 | 3;
}) {
  const Element = level === 2 ? 'h2' : 'h3';
  return (
    <Element id={id} className="text-base font-bold text-app-text">
      {children}
    </Element>
  );
}
