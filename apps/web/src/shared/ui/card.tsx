import type { HTMLAttributes } from 'react';

/** A raised surface: rounded, a hairline border and a soft shadow; follows night mode. */
export function Card({ className = '', ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-2xl border border-(--color-border) bg-(--color-surface) p-6 text-(--color-text) shadow-(--shadow-card) ${className}`}
      {...rest}
    />
  );
}
