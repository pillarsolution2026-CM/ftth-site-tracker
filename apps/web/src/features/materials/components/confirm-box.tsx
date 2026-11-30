'use client';

import { useEffect, useRef } from 'react';
import type { MessageKey } from '@ftth/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';

interface ConfirmBoxProps {
  idPrefix: string;
  title: string;
  explain: string;
  confirmLabel: string;
  pending: boolean;
  errorKey: MessageKey | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Inline confirmation before taking something out; it says what happens. */
export function ConfirmBox({
  idPrefix,
  title,
  explain,
  confirmLabel,
  pending,
  errorKey,
  onConfirm,
  onCancel,
}: ConfirmBoxProps) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={`${idPrefix}-title`}
      aria-describedby={`${idPrefix}-explain`}
      className="flex flex-col gap-3 rounded-lg border-2 border-(--status-inProgress) p-4"
    >
      <h3
        id={`${idPrefix}-title`}
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {title}
      </h3>
      <p id={`${idPrefix}-explain`} className="m-0">
        {explain}
      </p>
      {errorKey ? <Notice kind="error">{t(errorKey)}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onConfirm} disabled={pending}>
          {pending ? t('common.saving') : confirmLabel}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
