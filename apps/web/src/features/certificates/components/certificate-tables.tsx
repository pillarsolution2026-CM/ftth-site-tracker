'use client';

import type { CertificateLine, CertificateTotals } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { EmptyList } from '@/shared/ui/list-state';
import { Notice } from '@/shared/ui/notice';
import { PANEL } from '@/shared/ui/page-intro';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { lineMoneyText, textOrDash, totalMoneyText } from '../model/certificate-model';

/** Quantities are shown exactly as sent; money is rounded for display only (lines 2, totals 3). */
export function CertificateLinesTable({ lines }: { lines: CertificateLine[] }) {
  const { t } = useI18n();
  if (lines.length === 0) return <EmptyList>{t('certificates.noLines')}</EmptyList>;
  return (
    <Table aria-label={t('certificates.lines')}>
      <thead>
        <tr>
          <Th>{t('certificates.col.code')}</Th>
          <Th>{t('certificates.col.description')}</Th>
          <Th>{t('certificates.col.unit')}</Th>
          <Th>{t('certificates.col.workType')}</Th>
          <Th className="text-end">{t('certificates.col.quantity')}</Th>
          <Th className="text-end">{t('certificates.col.addedBackCut')}</Th>
          <Th className="text-end">{t('certificates.col.unitPrice')}</Th>
          <Th className="text-end">{t('certificates.col.lineTotal')}</Th>
          <Th className="text-end">{t('certificates.col.clientQuantity')}</Th>
          <Th className="text-end">{t('certificates.col.clientCut')}</Th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.workOrderItemId} data-item={line.workOrderItemId}>
            <Td className="whitespace-nowrap">
              <Ltr>{line.code}</Ltr>
            </Td>
            <Td className="min-w-56">{line.description}</Td>
            <Td className="max-w-48 min-w-16 wrap-break-word">{line.unit}</Td>
            <Td>{t(`items.workTypes.${line.workType}`)}</Td>
            <Td className="text-end">
              <Ltr>{line.quantity}</Ltr>
            </Td>
            <Td className="text-end">
              <Ltr>{line.addedBackCut}</Ltr>
            </Td>
            <Td className="text-end">
              <Ltr>{line.unitPrice}</Ltr>
            </Td>
            <Td className="text-end font-semibold">
              <Ltr>{lineMoneyText(line.lineTotal)}</Ltr>
            </Td>
            <Td className="text-end">
              <Ltr>{textOrDash(line.clientQuantity)}</Ltr>
            </Td>
            <Td className="text-end">
              <Ltr>{textOrDash(line.clientCut)}</Ltr>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** One line of the invoice summary; the grand total is a highlighted band. */
function TotalRow({
  label,
  value,
  strong,
  muted,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? 'flex items-center justify-between gap-4 bg-(--color-accent)/15 px-5 py-3 text-lg font-bold'
          : `flex justify-between gap-4 border-b border-(--color-border) px-5 py-2 ${muted ? 'text-sm text-(--color-textMuted)' : 'font-medium'}`
      }
    >
      <dt>{label}</dt>
      <dd className="m-0 tabular-nums">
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
    <section
      aria-label={t('certificates.totals.title')}
      className={`${PANEL} w-full max-w-xl self-end overflow-hidden`}
    >
      <h2 className="border-b border-(--color-border) px-5 py-3 text-lg font-semibold">
        {t('certificates.totals.title')}
      </h2>
      <dl className="m-0">
        {totals.sections.map((section) => (
          <TotalRow
            muted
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
        <Notice kind="warning" className="m-3">
          {t('certificates.checks.vatMissing')}
        </Notice>
      ) : null}
    </section>
  );
}
