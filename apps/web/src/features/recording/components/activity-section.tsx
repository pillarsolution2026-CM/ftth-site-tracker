'use client';

import { WORK_TYPES, type WorkType } from '@ftth/shared';
import { useI18n } from '@/shared/i18n/locale-provider';

interface Props {
  workType: WorkType | null;
  /** The «التخطيط» button fixes the activity to planning. */
  fixed: boolean;
  onChange: (workType: WorkType) => void;
}

/** The activity (work type), exactly as on the phone: civil, installation, planning. */
export function ActivitySection({ workType, fixed, onChange }: Props) {
  const { t } = useI18n();
  return (
    <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
      <legend className="mb-1 text-sm font-medium">{t('recording.activity.label')}</legend>
      {WORK_TYPES.map((type) => (
        <label
          key={type}
          className={
            'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 ' +
            (workType === type ? 'border-(--color-brand) font-semibold' : 'border-(--color-border)')
          }
        >
          <input
            type="radio"
            name="record-activity"
            value={type}
            checked={workType === type}
            disabled={fixed && type !== 'planning'}
            onChange={() => onChange(type)}
            className="size-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)"
          />
          <span>{t(`items.workTypes.${type}`)}</span>
        </label>
      ))}
      {fixed ? <p className="m-0 w-full text-sm">{t('recording.activity.fixed')}</p> : null}
    </fieldset>
  );
}
