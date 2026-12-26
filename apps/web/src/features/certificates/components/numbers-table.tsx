'use client';

import type { CertificateNumberRow } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import {
  groupNumberRows,
  parseNumber,
  PROBLEM_MESSAGES,
  problemsByFeature,
} from '../model/numbers-model';

const FIELD =
  'min-h-11 w-24 rounded-lg border border-(--color-border) bg-(--color-surface) px-3 text-base text-(--color-text) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus)';

/**
 * «ترقيم الأزبلت»: a table per site and cabinet with the design number, the type, the new number
 * (an input while editable) and the code as written. Presentational: the rows and the typed text
 * come from the hook.
 */
export function NumbersTable({
  rows,
  typed,
  editable,
  siteName,
  onType,
  onSettle,
}: {
  rows: readonly CertificateNumberRow[];
  /** Text typed per element, until the field is left. */
  typed: Readonly<Record<string, string>>;
  editable: boolean;
  siteName: (siteId: string) => string;
  onType: (featureId: string, text: string) => void;
  onSettle: (featureId: string) => void;
}) {
  const { t } = useI18n();
  const problems = problemsByFeature(rows);
  return (
    <div className="flex flex-col gap-4">
      {groupNumberRows(rows).map((group) => {
        const title = `${siteName(group.siteId)} · ${t('certificates.numbers.cabinet')} ${group.cabinetName}`;
        return (
          <section key={group.key} aria-label={title} className="flex flex-col gap-2">
            <h3 className="m-0 text-base font-semibold">
              {siteName(group.siteId)} · {t('certificates.numbers.cabinet')}{' '}
              <Ltr>{group.cabinetName}</Ltr>
            </h3>
            <Table aria-label={title}>
              <thead>
                <tr>
                  <Th>{t('certificates.numbers.plan')}</Th>
                  <Th>{t('certificates.numbers.type')}</Th>
                  <Th>{t('certificates.numbers.number')}</Th>
                  <Th>{t('certificates.numbers.code')}</Th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => {
                  const text = typed[row.featureId];
                  const wrongText = text !== undefined && parseNumber(text) === null;
                  const problem = problems.get(row.featureId);
                  const kind = t(`certificates.numbers.kind.${row.kind}`);
                  const errorId = `cert-number-${row.featureId}-error`;
                  return (
                    <tr key={row.featureId}>
                      <Td>
                        {row.planCode === null ? (
                          t('certificates.numbers.noPlan')
                        ) : (
                          <Ltr>{row.planCode}</Ltr>
                        )}
                      </Td>
                      <Td>{kind}</Td>
                      <Td>
                        {editable ? (
                          <>
                            <input
                              id={`cert-number-${row.featureId}`}
                              dir="ltr"
                              inputMode="numeric"
                              className={FIELD}
                              aria-label={`${kind} ${row.planCode ?? t('certificates.numbers.noPlan')}: ${t('certificates.numbers.number')}`}
                              aria-invalid={wrongText || problem !== undefined ? true : undefined}
                              aria-describedby={
                                wrongText || problem !== undefined ? errorId : undefined
                              }
                              value={text ?? String(row.number)}
                              onChange={(event) => onType(row.featureId, event.target.value)}
                              onBlur={() => onSettle(row.featureId)}
                            />
                            {wrongText || problem !== undefined ? (
                              <p
                                id={errorId}
                                className="m-0 flex items-center gap-1 text-sm text-(--status-rejected)"
                              >
                                <span aria-hidden="true">⚠</span>
                                <span>
                                  {wrongText
                                    ? t('certificates.numbers.invalidNumber')
                                    : t(PROBLEM_MESSAGES[problem ?? 'DUPLICATE'])}
                                </span>
                              </p>
                            ) : null}
                          </>
                        ) : (
                          <Ltr>{row.number}</Ltr>
                        )}
                      </Td>
                      <Td>
                        <Ltr>{row.code}</Ltr>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </section>
        );
      })}
    </div>
  );
}
