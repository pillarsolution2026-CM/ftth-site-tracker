import type { ComponentPropsWithRef } from 'react';

type Variant = 'primary' | 'outline';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-linear-to-b from-(--color-brand) to-(--color-brandHover) text-(--color-brandContrast) border-transparent ' +
    'shadow-[0_1px_2px_rgb(16_24_40/12%),inset_0_1px_0_rgb(255_255_255/14%)] ' +
    'enabled:hover:brightness-110 enabled:active:translate-y-px',
  outline:
    'bg-(--color-surface) text-(--color-link) border-(--color-link)/70 ' +
    'enabled:hover:border-(--color-link) enabled:hover:bg-(--color-brand)/10 enabled:active:translate-y-px',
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
        'transition-[background-color,border-color,filter,transform] motion-reduce:transition-none ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ' +
        'disabled:cursor-not-allowed disabled:opacity-60 ' +
        `${VARIANTS[variant]} ${className}`
      }
      {...rest}
    />
  );
}
