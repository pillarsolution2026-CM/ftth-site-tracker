import type { ComponentPropsWithRef } from 'react';

type Variant = 'primary' | 'outline';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-(--color-brand) text-(--color-brandContrast) border-transparent shadow-sm ' +
    'enabled:hover:bg-(--color-brandHover)',
  outline:
    'bg-(--color-surface) text-(--color-link) border-(--color-link) ' +
    'enabled:hover:bg-(--color-brand)/10',
};

interface ButtonProps extends ComponentPropsWithRef<'button'> {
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
        'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-4 text-base font-semibold ' +
        'transition-colors motion-reduce:transition-none ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
        'disabled:cursor-not-allowed disabled:opacity-60 ' +
        `${VARIANTS[variant]} ${className}`
      }
      {...rest}
    />
  );
}
