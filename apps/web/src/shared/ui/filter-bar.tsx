'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/shared/i18n/locale-provider';
import { PANEL } from './page-intro';

interface FilterBarProps {
  /** The filter fields (Select, Input…); each keeps its own label. */
  children: ReactNode;
  /** A short line at the end, such as the number of results. */
  summary?: ReactNode;
  /** True when a filter is set away from its default: shows «مسح التصفية». */
  active?: boolean;
  /** Puts every filter back to its default. */
  onClear?: () => void;
  className?: string;
}

/**
 * The filters of a list in one bar above it: a «تصفية» title with a funnel, the fields side by
 * side (stacked on a phone), and at the end the result count and a button that clears them.
 */
export function FilterBar({
  children,
  summary,
  active = false,
  onClear,
  className = '',
}: FilterBarProps) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('common.filters')}
      className={`${PANEL} flex flex-wrap items-end gap-x-4 gap-y-3 p-3 sm:px-4 ${className}`}
    >
      <span className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-(--color-textMuted)">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 5h18l-7 8v6l-4-2v-4z" />
        </svg>
        {t('common.filters')}
        {active ? (
          <span
            aria-hidden="true"
            className="inline-block size-2 rounded-full bg-(--color-accent)"
          />
        ) : null}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3 [&>*]:min-w-48 [&>*]:flex-1 sm:[&>*]:max-w-80 [&_input]:w-full [&_select]:w-full">
        {children}
      </div>
      <div className="ms-auto flex min-h-11 flex-wrap items-center gap-3">
        {summary ? (
          <span className="text-sm font-medium text-(--color-textMuted)">{summary}</span>
        ) : null}
        {onClear && active ? (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-(--color-link) transition-colors hover:bg-(--color-brand)/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) motion-reduce:transition-none"
          >
            <span aria-hidden="true">✕</span>
            {t('common.clearFilters')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
