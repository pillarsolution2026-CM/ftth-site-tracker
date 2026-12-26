'use client';

import type {
  ContractorCertificate,
  ContractorCertificateDetailLine,
  ContractorCertificateHeader,
  ContractorCertificateLine,
} from '@ftth/shared';

import { Ltr } from '@/shared/ui/ltr';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  linesOfSection,
  lineMoneyText,
  placeOf,
  textOrDash,
  totalMoneyText,
} from '../model/contractor-certificate-model';

type SectionTotal = ContractorCertificate['sections'][number];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-(--color-textMuted)">{label}</dt>
      <dd className="m-0 font-semibold">{children}</dd>
    </div>
  );
}

const joinNames = (names: readonly string[]): string =>
  names.length === 0 ? '—' : names.join('، ');

/**
 * The description, then the scope he holds of the item (ADR-093, user test item 15: a splice row
 * read only «تركيب بوكسيات …»).
 */
function Described({ line }: { line: Pick<ContractorCertificateLine, 'description' | 'scope'> }) {
  const { t } = useI18n();
  return (
    <>
      {line.description}
      {line.scope ? (
        <span className="block text-sm font-semibold" data-line-scope>
          {t('contractorCertificates.scope', { scope: line.scope })}
        </span>
      ) : null}
    </>
  );
}

/**
 * The header of the printed certificate: contract, contractor, number, work order, central,
 * governorate, sites, cabinets and supervisors. Codes and numbers stay LTR.
 */
export function ContractorCertificateHeaderBlock({
  header,
  number,
}: {
  header: ContractorCertificateHeader;
  number: number | null;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t('contractorCertificates.header.title')}>
      <dl className="m-0 grid gap-3 sm:grid-cols-3">
        <Field label={t('contractorCertificates.header.contract')}>
          <Ltr>{header.contractNumber}</Ltr>
          {header.contractName ? <> {header.contractName}</> : null}
        </Field>
        <Field label={t('contractorCertificates.header.contractor')}>{header.contractorName}</Field>
        <Field label={t('contractorCertificates.header.number')}>
          {/* A draft says when it is numbered, not «مسودة» again beside its state (PR 7). */}
          {number === null ? t('contractorCertificates.header.numberOnIssue') : <Ltr>{number}</Ltr>}
        </Field>
        <Field label={t('contractorCertificates.header.workOrder')}>
          <Ltr>{header.workOrderNumber}</Ltr>
        </Field>
        <Field label={t('contractorCertificates.header.central')}>
          {textOrDash(header.central)}
        </Field>
        <Field label={t('contractorCertificates.header.governorate')}>
          {textOrDash(header.governorate)}
        </Field>
        <Field label={t('contractorCertificates.header.sites')}>
          {joinNames(header.siteNames)}
        </Field>
        <Field label={t('contractorCertificates.header.cabinets')}>
          {joinNames(header.cabinetNames)}
        </Field>
        <Field label={t('contractorCertificates.header.supervisors')}>
          {joinNames(header.supervisorNames)}
        </Field>
      </dl>
    </section>
  );
}

/** Money is rounded for display only (lines 2, totals 3); quantities stay as sent. */
function LinesTable({
  lines,
  ariaLabel,
  footerLabel,
  footerTotal,
}: {
  lines: readonly ContractorCertificateLine[];
  ariaLabel: string;
  footerLabel: string;
  footerTotal: string;
}) {
  const { t } = useI18n();
  return (
    <Table aria-label={ariaLabel}>
      <thead>
        <tr>
          <Th>{t('contractorCertificates.col.code')}</Th>
          <Th>{t('contractorCertificates.col.description')}</Th>
          <Th>{t('contractorCertificates.col.unit')}</Th>
          <Th>{t('contractorCertificates.col.quantity')}</Th>
          <Th>{t('contractorCertificates.col.unitPrice')}</Th>
          <Th>{t('contractorCertificates.col.lineTotal')}</Th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line, index) => (
          <tr
            key={`${line.workOrderItemId}:${line.scope ?? ''}:${line.unitPrice}:${String(index)}`}
          >
            <Td>
              <Ltr>{line.code}</Ltr>
            </Td>
            <Td>
              <Described line={line} />
            </Td>
            <Td className="max-w-48 min-w-16 wrap-break-word">{line.unit}</Td>
            <Td>
              <Ltr>{line.quantity}</Ltr>
            </Td>
            <Td>
              <Ltr>{line.unitPrice}</Ltr>
            </Td>
            <Td>
              <Ltr>{lineMoneyText(line.lineTotal)}</Ltr>
            </Td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <Th scope="row" colSpan={5}>
            {footerLabel}
          </Th>
          <Td className="font-semibold">
            <Ltr>{footerTotal}</Ltr>
          </Td>
        </tr>
      </tfoot>
    </Table>
  );
}

/** The lines by section (civil, installation, planning), each with its section total. */
export function ContractorCertificateSections({
  lines,
  sections,
}: {
  lines: readonly ContractorCertificateLine[];
  sections: readonly SectionTotal[];
}) {
  const { t } = useI18n();
  if (lines.length === 0) return <p>{t('contractorCertificates.noLines')}</p>;
  return (
    <section aria-label={t('contractorCertificates.lines')} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t('contractorCertificates.sectionsTitle')}</h2>
      {sections.map((section) => {
        const name = t(`items.workTypes.${section.workType}`);
        return (
          <section key={section.workType} aria-label={name} data-section={section.workType}>
            <h3 className="m-0 mb-1 text-base font-semibold">{name}</h3>
            <LinesTable
              lines={linesOfSection(lines, section.workType)}
              ariaLabel={name}
              footerLabel={t('contractorCertificates.sectionTotal', { section: name })}
              footerTotal={totalMoneyText(section.total)}
            />
          </section>
        );
      })}
    </section>
  );
}

/** Where the work is and who recorded it: a cabinet, «رئيسي» or «التخطيط», with the supervisor. */
export function ContractorCertificateDetail({
  detail,
}: {
  detail: readonly ContractorCertificateDetailLine[];
}) {
  const { t } = useI18n();
  if (detail.length === 0) return null;
  return (
    <section aria-label={t('contractorCertificates.detail.title')}>
      <h2 className="text-lg font-semibold">{t('contractorCertificates.detail.title')}</h2>
      <Table aria-label={t('contractorCertificates.detail.title')}>
        <thead>
          <tr>
            <Th>{t('contractorCertificates.detail.place')}</Th>
            <Th>{t('contractorCertificates.detail.site')}</Th>
            <Th>{t('contractorCertificates.detail.supervisor')}</Th>
            <Th>{t('contractorCertificates.col.code')}</Th>
            <Th>{t('contractorCertificates.col.description')}</Th>
            <Th>{t('contractorCertificates.col.unit')}</Th>
            <Th>{t('contractorCertificates.col.quantity')}</Th>
            <Th>{t('contractorCertificates.col.unitPrice')}</Th>
            <Th>{t('contractorCertificates.col.lineTotal')}</Th>
          </tr>
        </thead>
        <tbody>
          {detail.map((row, index) => {
            const place = placeOf(row);
            return (
              <tr
                key={`${row.place}:${row.siteId}:${row.cabinetName ?? ''}:${row.workOrderItemId}:${row.scope ?? ''}:${row.unitPrice}:${row.supervisorName}:${String(index)}`}
              >
                <Td>
                  {place.kind === 'cabinet' ? (
                    <Ltr>{place.name}</Ltr>
                  ) : (
                    t(`contractorCertificates.detail.${place.kind}`)
                  )}
                </Td>
                <Td>{row.siteName}</Td>
                <Td>{row.supervisorName}</Td>
                <Td>
                  <Ltr>{row.code}</Ltr>
                </Td>
                <Td>
                  <Described line={row} />
                </Td>
                <Td className="max-w-48 min-w-16 wrap-break-word">{row.unit}</Td>
                <Td>
                  <Ltr>{row.quantity}</Ltr>
                </Td>
                <Td>
                  <Ltr>{row.unitPrice}</Ltr>
                </Td>
                <Td>
                  <Ltr>{lineMoneyText(row.lineTotal)}</Ltr>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </section>
  );
}

/** «الإجمالي بدون أي خصومات»: the works value only. */
export function ContractorCertificateTotal({
  total,
  currency,
}: {
  total: string;
  currency: string;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t('contractorCertificates.total')} className="max-w-xl">
      <dl className="m-0">
        <div className="flex justify-between gap-4 border-b border-(--color-border) py-1 font-semibold">
          <dt>
            {t('contractorCertificates.total')} ({currency})
          </dt>
          <dd className="m-0">
            <Ltr>{totalMoneyText(total)}</Ltr>
          </dd>
        </div>
      </dl>
      <p className="m-0 mt-1 text-sm text-(--color-textMuted)">
        {t('contractorCertificates.totalNote')}
      </p>
    </section>
  );
}
