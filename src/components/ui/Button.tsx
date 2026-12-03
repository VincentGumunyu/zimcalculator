'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { classNames } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'onPrimary';
export type ButtonSize = 'sm' | 'md' | 'lg';

/**
 * The visual shape of a secondary button, for controls that have to be a real
 * link (`tel:`, `sms:`, a web address) rather than a script.
 *
 * Kept here, next to the buttons it has to sit beside, so a call button and a
 * cancel button cannot drift apart.
 */
export const linkButtonClasses =
  'inline-flex min-h-11 items-center justify-center rounded-2xl border border-app-accent bg-app-surface px-3 text-sm font-medium text-app-text transition-colors hover:bg-app-accent-soft';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-app-primary text-app-primary-on shadow-app-card hover:bg-app-primary-strong active:scale-95',
  secondary: 'border border-app-accent bg-app-surface text-app-text hover:bg-app-accent-soft',
  ghost: 'text-app-secondary hover:bg-app-surface-muted hover:text-app-text',
  danger: 'bg-app-danger text-app-danger-on shadow-app-card hover:bg-app-danger-strong active:scale-95',
  // For use inside a plum header or on a plum surface, where a neutral button
  // would be illegible.
  onPrimary: 'text-app-primary-on hover:bg-white/15',
};

/**
 * Every size keeps at least a 44px tap target, the minimum that stays reliable
 * for users with limited dexterity or a cracked screen.
 */
const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 text-sm',
  md: 'min-h-11 px-4 text-sm',
  lg: 'min-h-12 px-5 text-base',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly fullWidth?: boolean;
  readonly children: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', fullWidth = false, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={classNames(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-medium transition',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    />
  );
});

/** Square icon-only button, used for header and sheet controls. */
export const IconButton = forwardRef<HTMLButtonElement, ButtonProps>(function IconButton(
  { variant = 'ghost', className, ...rest },
  ref,
) {
  return <Button ref={ref} variant={variant} size="md" className={classNames('px-0', className)} {...rest} />;
});
