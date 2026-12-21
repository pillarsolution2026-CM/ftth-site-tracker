'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/shared/i18n/locale-provider';

/** «جارٍ التحميل…» with a small spinner (still when the user asks for less motion). */
export function LoadingState({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  return (
    <p
      role="status"
      className={`m-0 flex items-center gap-2 py-6 text-(--color-textMuted) ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-block size-4 shrink-0 rounded-full border-2 border-(--color-border) border-t-(--color-link) motion-safe:animate-spin"
      />
      {t('common.loading')}
    </p>
  );
}

/**
 * A list with nothing in it (or nothing that matches the filters): the same words as before, in a
 * quiet dashed box so it reads as a state of the list and not as a stray line.
 */
export function EmptyList({
  children,
  icon = '○',
  status = false,
  className = '',
}: {
  children: ReactNode;
  icon?: string;
  /** Announce politely (a filter that matched nothing). */
  status?: boolean;
  className?: string;
}) {
  return (
    <p
      role={status ? 'status' : undefined}
      className={`m-0 flex flex-col items-center gap-2 rounded-xl border border-dashed border-(--color-border) bg-(--color-surface)/60 px-4 py-8 text-center text-(--color-textMuted) ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-10 items-center justify-center rounded-full bg-(--color-brand)/10 text-lg text-(--color-link)"
      >
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}
