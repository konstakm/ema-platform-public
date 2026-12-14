import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'md' | 'sm';

interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Square, icon-only button. Pass an aria-label. */
  iconOnly?: boolean;
  className?: string;
}

/** Class string for the shared .btn system; use on <Link> and other non-button elements. */
export function buttonClass({ variant = 'secondary', size = 'md', iconOnly, className }: ButtonStyleOptions = {}) {
  return [
    'btn',
    `btn-${variant}`,
    size === 'sm' && 'btn-sm',
    iconOnly && 'btn-icon',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleOptions {
  loading?: boolean;
}

/** The dashboard button. Variants: primary (main action), secondary (default), danger, ghost, sage. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, iconOnly, loading, className, disabled, type = 'button', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, iconOnly, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="btn-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
});

/** Blur-masked label swap for Copy → Copied ✓ / Save → Saved ✓ without width jitter. */
export function ButtonStatusLabel({
  active,
  idle,
  done,
  minWidth,
}: {
  active: boolean;
  idle: React.ReactNode;
  done: React.ReactNode;
  minWidth?: string;
}) {
  return (
    <span
      className="btn-status-swap"
      data-active={active ? 'true' : undefined}
      style={minWidth ? { minWidth } : undefined}
    >
      {active ? done : idle}
    </span>
  );
}

/**
 * A button label that keeps the width of its widest text, so the button does not resize
 * (and move the buttons beside it) when it changes, e.g. Save → Saving...
 */
export function StableLabel({ current, labels }: { current: string; labels: string[] }) {
  return (
    <span className="stable-label">
      {labels.map((label) => (
        <span key={label} data-current={label === current ? 'true' : undefined}>
          {label}
        </span>
      ))}
    </span>
  );
}
