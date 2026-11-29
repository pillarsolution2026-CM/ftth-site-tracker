'use client';

import type { CertificateLine, CertificateTotals } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { lineMoneyText, textOrDash, totalMoneyText } from '../model/certificate-model';

/** Quantities are shown exactly as sent; money is rounded for display only (lines 2, totals 3). */
export function CertificateLinesTable({ lines }: { lines: CertificateLine[] }) {
  const { t } = useI18n();
  if (lines.length === 0) return <p>{t('certificates.noLines')}</p>;
  return (
    <Table aria-label={t('certificates.lines')}>
      <thead>
        <tr>
          <Th>{t('certificates.col.code')}</Th>
          <Th>{t('certificates.col.description')}</Th>
          <Th>{t('certificates.col.unit')}</Th>
          <Th>{t('certificates.col.workType')}</Th>
          <Th>{t('certificates.col.quantity')}</Th>
          <Th>{t('certificates.col.addedBackCut')}</Th>
          <Th>{t('certificates.col.unitPrice')}</Th>
          <Th>{t('certificates.col.lineTotal')}</Th>
          <Th>{t('certificates.col.clientQuantity')}</Th>
          <Th>{t('certificates.col.clientCut')}</Th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.workOrderItemId} data-item={line.workOrderItemId}>
            <Td>
              <Ltr>{line.code}</Ltr>
            </Td>
            <Td>{line.description}</Td>
            <Td className="max-w-48 min-w-16 wrap-break-word">{line.unit}</Td>
            <Td>{t(`items.workTypes.${line.workType}`)}</Td>
            <Td>
              <Ltr>{line.quantity}</Ltr>
            </Td>
            <Td>
              <Ltr>{line.addedBackCut}</Ltr>
            </Td>
            <Td>
              <Ltr>{line.unitPrice}</Ltr>
            </Td>
            <Td>
              <Ltr>{lineMoneyText(line.lineTotal)}</Ltr>
            </Td>
            <Td>
              <Ltr>{textOrDash(line.clientQuantity)}</Ltr>
            </Td>
            <Td>
              <Ltr>{textOrDash(line.clientCut)}</Ltr>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={`flex justify-between gap-4 border-b border-(--color-border) py-1 ${strong ? 'font-semibold' : ''}`}
    >
      <dt>{label}</dt>
      <dd className="m-0">
        <Ltr>{value}</Ltr>
      </dd>
    </div>
  );
}

/**
 * Totals in the order of the client's invoice: sections, works total, علاوة (only when the
 * contract has one), total before VAT, VAT % and VAT, grand total.
 */
export function CertificateTotalsBlock({
  totals,
  currency,
}: {
  totals: CertificateTotals;
  currency: string;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t('certificates.totals.title')} className="max-w-xl">
      <h2 className="text-lg font-semibold">{t('certificates.totals.title')}</h2>
      <dl className="m-0">
        {totals.sections.map((section) => (
          <TotalRow
            key={section.workType}
            label={t(`items.workTypes.${section.workType}`)}
            value={totalMoneyText(section.total)}
          />
        ))}
        <TotalRow
          label={t('certificates.totals.works')}
          value={totalMoneyText(totals.worksTotal)}
        />
        {totals.allowance !== null && totals.allowancePercent !== null ? (
          <TotalRow
            label={`${t('certificates.totals.allowance')} (${totals.allowancePercent}%)`}
            value={totalMoneyText(totals.allowance)}
          />
        ) : null}
        <TotalRow
          label={t('certificates.totals.beforeVat')}
          value={totalMoneyText(totals.totalBeforeVat)}
        />
        {totals.vat !== null && totals.vatPercent !== null ? (
          <TotalRow
            label={`${t('certificates.totals.vat')} (${totals.vatPercent}%)`}
            value={totalMoneyText(totals.vat)}
          />
        ) : null}
        <TotalRow
          strong
          label={`${t('certificates.totals.grandTotal')} (${currency})`}
          value={totalMoneyText(totals.grandTotal)}
        />
      </dl>
      {totals.vatPercent === null ? (
        <Notice kind="warning" className="mt-2">
          {t('certificates.checks.vatMissing')}
        </Notice>
      ) : null}
    </section>
  );
}
