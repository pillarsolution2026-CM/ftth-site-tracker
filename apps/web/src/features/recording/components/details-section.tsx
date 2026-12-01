'use client';

import { EXECUTION_LIMITS } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';

interface Props {
  /** The effective work date (YYYY-MM-DD) and today (Africa/Cairo). */
  day: string;
  today: string;
  /** Rows dropped by the last date change (contractors not yet registered that day). */
  dropped: number;
  label: string;
  note: string;
  onDate: (day: string) => void;
  onLabel: (label: string) => void;
  onNote: (note: string) => void;
}

/** Work date (today or earlier, never later), label (defaults to the element code) and note. */
export function DetailsSection({
  day,
  today,
  dropped,
  label,
  note,
  onDate,
  onLabel,
  onNote,
}: Props) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Input
          id="record-date"
          type="date"
          label={t('field.update.workDate.label')}
          value={day}
          max={today}
          dir="ltr"
          onChange={(event) => onDate(event.target.value)}
        />
        <Button variant="outline" disabled={day === today} onClick={() => onDate(today)}>
          {t('field.update.workDate.today')}
        </Button>
      </div>
      {dropped > 0 ? (
        <Notice kind="warning">
          <span data-dropped-contractors>{t('field.update.workDate.dropped')}</span>
        </Notice>
      ) : null}
      <Input
        id="record-label"
        label={t('field.update.label')}
        value={label}
        maxLength={EXECUTION_LIMITS.labelMaxLength + 50}
        onChange={(event) => onLabel(event.target.value)}
      />
      <Textarea
        id="record-note"
        label={t('field.update.note')}
        value={note}
        rows={3}
        onChange={(event) => onNote(event.target.value)}
      />
    </div>
  );
}
