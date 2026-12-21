'use client';

import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useChanged, useDiscardGuard } from '@/shared/ui/discard-confirm';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/form-controls';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import type { HeaderFormErrors, HeaderFormValues } from '../model/header-form';

export interface HeaderFormViewProps {
  idPrefix: string;
  values: HeaderFormValues;
  errors: HeaderFormErrors;
  pending: boolean;
  submitLabel: string;
  errorCode: ClientErrorCode | null;
  /** Version conflict on edit: somebody else changed it (or the number is taken). */
  conflict: boolean;
  onChange: (
    field: keyof HeaderFormValues,
  ) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel?: () => void;
  onReload?: () => void;
  /** Extra content between the fields and the buttons (the line picker of the create screen). */
  children?: ReactNode;
}

export function HeaderFormView({
  idPrefix,
  values,
  errors,
  pending,
  submitLabel,
  errorCode,
  conflict,
  onChange,
  onSubmit,
  onCancel,
  onReload,
  children,
}: HeaderFormViewProps) {
  const { t } = useI18n();
  // Something typed is asked about before «إلغاء» drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(values);
  const err = (field: keyof HeaderFormValues) => {
    const key = errors[field];
    return key ? t(key) : undefined;
  };
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {conflict ? (
        <Notice kind="warning">
          <p>{t('workOrders.conflictOnUpdate')}</p>
          {onReload ? (
            <Button variant="outline" className="mt-2" onClick={onReload}>
              {t('workOrders.reload')}
            </Button>
          ) : null}
        </Notice>
      ) : errorCode ? (
        <ErrorNotice code={errorCode} />
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id={`${idPrefix}-number`}
          dir="ltr"
          label={t('workOrders.number')}
          required
          aria-required="true"
          value={values.number}
          onChange={onChange('number')}
          error={err('number')}
        />
        <Input
          id={`${idPrefix}-issuedOn`}
          type="date"
          dir="ltr"
          label={t('workOrders.issuedOn')}
          value={values.issuedOn}
          onChange={onChange('issuedOn')}
          error={err('issuedOn')}
        />
      </div>
      <Input
        id={`${idPrefix}-central`}
        label={t('workOrders.central')}
        value={values.central}
        onChange={onChange('central')}
        error={err('central')}
      />
      <Input
        id={`${idPrefix}-governorate`}
        label={t('workOrders.governorate')}
        value={values.governorate}
        onChange={onChange('governorate')}
        error={err('governorate')}
      />
      <Input
        id={`${idPrefix}-allowancePercent`}
        dir="ltr"
        inputMode="decimal"
        label={t('workOrders.allowancePercent')}
        value={values.allowancePercent}
        onChange={onChange('allowancePercent')}
        error={err('allowancePercent')}
      />
      <Input
        id={`${idPrefix}-title`}
        label={t('workOrders.title')}
        value={values.title}
        onChange={onChange('title')}
        error={err('title')}
      />
      <Textarea
        id={`${idPrefix}-notes`}
        label={t('workOrders.notes')}
        rows={3}
        value={values.notes}
        onChange={onChange('notes')}
        error={err('notes')}
      />
      {children}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? t('common.saving') : submitLabel}
        </Button>
        {onCancel ? (
          <Button variant="outline" onClick={() => discard.guard(entered, onCancel)}>
            {t('common.cancel')}
          </Button>
        ) : null}
      </div>
      <DiscardConfirm guard={discard} id={`${idPrefix}-discard`} />
    </form>
  );
}
