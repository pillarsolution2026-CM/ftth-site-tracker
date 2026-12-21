'use client';

import type { MessageKey } from '@ftth/i18n';
import type { Certificate } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { DiscardConfirm, useChanged, useDiscardGuard } from '@/shared/ui/discard-confirm';
import { Textarea } from '@/shared/ui/form-controls';
import { Input } from '@/shared/ui/input';
import { Ltr } from '@/shared/ui/ltr';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { clientQuantityOf, type ApprovalForm } from '../model/certificate-model';

interface ClientApprovalFormProps {
  lines: Certificate['lines'];
  form: ApprovalForm;
  lineErrors: Record<string, MessageKey>;
  dateError: boolean;
  pending: boolean;
  onDate: (value: string) => void;
  onNote: (value: string) => void;
  onQuantity: (itemId: string, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

/** One client quantity per line (default = the line quantity, never above it). */
export function ClientApprovalForm(props: ClientApprovalFormProps) {
  const { t } = useI18n();
  // Something typed is asked about before «إلغاء» drops it (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useChanged(props.form);
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <h2 className="text-lg font-semibold">{t('certificates.approval.title')}</h2>
      <p className="m-0 text-sm">{t('certificates.approval.hint')}</p>
      <Input
        id="cert-approval-date"
        type="date"
        dir="ltr"
        label={t('certificates.approval.date')}
        value={props.form.approvedOn}
        error={props.dateError ? t('validation.date') : undefined}
        onChange={(event) => props.onDate(event.target.value)}
      />
      <Table aria-label={t('certificates.approval.title')}>
        <thead>
          <tr>
            <Th>{t('certificates.col.code')}</Th>
            <Th>{t('certificates.col.description')}</Th>
            <Th>{t('certificates.col.quantity')}</Th>
            <Th>{t('certificates.col.clientQuantity')}</Th>
          </tr>
        </thead>
        <tbody>
          {props.lines.map((line) => {
            const problem = props.lineErrors[line.workOrderItemId];
            return (
              <tr key={line.workOrderItemId}>
                <Td>
                  <Ltr>{line.code}</Ltr>
                </Td>
                <Td>{line.description}</Td>
                <Td>
                  <Ltr>{line.quantity}</Ltr>
                </Td>
                <Td>
                  <Input
                    id={`cert-client-qty-${line.workOrderItemId}`}
                    dir="ltr"
                    inputMode="decimal"
                    label={`${t('certificates.col.clientQuantity')} ${line.code}`}
                    value={clientQuantityOf(props.form, line)}
                    error={problem ? t(problem) : undefined}
                    onChange={(event) => props.onQuantity(line.workOrderItemId, event.target.value)}
                  />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <Textarea
        id="cert-approval-note"
        label={t('certificates.approval.note')}
        rows={2}
        value={props.form.note}
        onChange={(event) => props.onNote(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={props.pending}>
          {props.pending ? t('common.saving') : t('certificates.approval.submit')}
        </Button>
        <Button variant="outline" onClick={() => discard.guard(entered, props.onCancel)}>
          {t('common.cancel')}
        </Button>
      </div>
      <DiscardConfirm guard={discard} id="approval-discard" />
    </form>
  );
}
