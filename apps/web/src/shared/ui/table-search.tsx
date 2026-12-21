'use client';

import { useI18n } from '@/shared/i18n/locale-provider';

interface TableSearchProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** Rows matching the search. */
  shown: number;
  /** All rows of the table. */
  total: number;
}

/**
 * A search box above a long table: a magnifier inside the field, a clear button while there is
 * text, and «X من Y» once something is typed. Filtering is the table's own job.
 */
export function TableSearch({
  id,
  label,
  placeholder,
  value,
  onChange,
  shown,
  total,
}: TableSearchProps) {
  const { t } = useI18n();
  return (
    <div role="search" className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2">
      <div className="flex min-w-64 flex-1 flex-col gap-1 sm:max-w-md">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        <div className="relative">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-(--color-textMuted)"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            id={id}
            type="search"
            autoComplete="off"
            value={value}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
            className={
              'min-h-11 w-full rounded-lg border border-(--color-border) bg-(--color-surface) ps-10 pe-3 text-base text-(--color-text) ' +
              'shadow-[inset_0_1px_2px_rgb(16_24_40/5%)] hover:border-(--color-textMuted) focus:border-(--color-link) ' +
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)'
            }
          />
        </div>
      </div>
      {value.trim() ? (
        <div className="flex min-h-11 items-center gap-3">
          <span aria-live="polite" className="text-sm text-(--color-textMuted)">
            {t('common.tableSearch.showing', { shown, total })}
          </span>
          <button
            type="button"
            onClick={() => onChange('')}
            className="min-h-11 rounded-lg px-3 text-sm font-semibold text-(--color-link) hover:bg-(--color-surfaceMuted) focus-visible:outline-2 focus-visible:outline-(--color-focus)"
          >
            {t('common.tableSearch.clear')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
