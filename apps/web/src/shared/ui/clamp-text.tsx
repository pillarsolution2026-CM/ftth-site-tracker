'use client';

import { useId, useState } from 'react';
import { useI18n } from '@/shared/i18n/locale-provider';

/** Texts longer than this many characters start folded to two lines. */
export const CLAMP_THRESHOLD = 140;

/**
 * Long text folded to two lines with a «عرض الكل / عرض أقل» toggle. The whole text stays in
 * the page (only hidden by CSS), so search and screen readers still find all of it.
 */
export function ClampText({ text, className }: { text: string; className?: string }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  if (text.length <= CLAMP_THRESHOLD) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      <span id={id} className={open ? 'block whitespace-pre-line' : 'line-clamp-2'}>
        {text}
      </span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="mt-1 inline-flex items-center gap-1 rounded text-sm font-medium text-(--color-link) underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-(--color-link)"
      >
        <span aria-hidden="true" className={open ? 'rotate-180' : undefined}>
          ▾
        </span>
        {open ? t('common.showLess') : t('common.showAll')}
      </button>
    </span>
  );
}
