'use client';

import { useI18n } from '@/shared/i18n/locale-provider';
import { Button } from './button';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Previous / «صفحة 1 من 3 (42)» / next; the arrows point the reading way (RTL aware). */
export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const { t } = useI18n();
  const pages = pageCount(total, pageSize);
  return (
    <nav
      aria-label={t('common.pagination')}
      className="mt-3 flex flex-wrap items-center justify-between gap-3"
    >
      <Button variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        <span aria-hidden="true" className="rtl:-scale-x-100">
          ←
        </span>
        {t('common.previous')}
      </Button>
      <span
        aria-live="polite"
        className="rounded-full bg-(--color-surfaceMuted) px-3 py-1 text-sm font-medium text-(--color-textMuted) tabular-nums"
      >
        {t('common.pageOf', { page, pages, total })}
      </span>
      <Button variant="outline" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
        {t('common.next')}
        <span aria-hidden="true" className="rtl:-scale-x-100">
          →
        </span>
      </Button>
    </nav>
  );
}
