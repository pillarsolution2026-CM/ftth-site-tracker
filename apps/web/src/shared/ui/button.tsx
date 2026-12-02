import type { ComponentPropsWithRef } from 'react';

type Variant = 'primary' | 'outline' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-(--color-brand) text-(--color-brandContrast) border-transparent shadow-sm ' +
    'hover:bg-(--color-brandHover)',
  outline:
    'bg-(--color-surface) text-(--color-brand) border-(--color-border) ' +
    'hover:border-(--color-brand) hover:bg-(--color-brandSoft)',
  secondary:
    'bg-(--color-brandSoft) text-(--color-brand) border-transparent hover:border-(--color-brand)',
  ghost: 'bg-transparent text-(--color-brand) border-transparent hover:bg-(--color-brandSoft)',
  danger:
    'bg-(--color-dangerSoft) text-(--status-rejected) border-transparent ' +
    'hover:border-(--status-rejected)',
};

interface ButtonProps extends ComponentPropsWithRef<'button'> {
  /**
   * primary: the main action of a screen; outline: other actions; secondary: a tinted
   * alternative; ghost: quiet actions in bars; danger: deletes or rejects.
   */
  variant?: Variant;
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={
        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 ' +
        'text-base font-semibold transition-colors duration-150 ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
        'disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none ' +
        `${VARIANTS[variant]} ${className}`
      }
      {...rest}
    />
  );
}
