import {
  certificateNumberCode,
  certificateNumberProblems,
  type CertificateNumberEdit,
  type CertificateNumberProblem,
  type CertificateNumberRow,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

export const NUMBER_MAX = 9999;

/** A typed number: a whole number 1…9999, else null (the field says so). */
export function parseNumber(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,4}$/.test(value)) return null;
  const number = Number(value);
  return number >= 1 && number <= NUMBER_MAX ? number : null;
}

export interface NumberGroup {
  key: string;
  siteId: string;
  cabinetName: string;
  rows: CertificateNumberRow[];
}

/** Rows by site and cabinet, in the order the API sends them. */
export function groupNumberRows(rows: readonly CertificateNumberRow[]): NumberGroup[] {
  const groups: NumberGroup[] = [];
  for (const row of rows) {
    const key = `${row.siteId}::${row.cabinetName}`;
    const last = groups.find((group) => group.key === key);
    if (last) last.rows.push(row);
    else groups.push({ key, siteId: row.siteId, cabinetName: row.cabinetName, rows: [row] });
  }
  return groups;
}

/** Back to what the system proposes. */
export const resetToProposed = (rows: readonly CertificateNumberRow[]): CertificateNumberRow[] =>
  rows.map((row) => ({
    ...row,
    number: row.proposed,
    code: certificateNumberCode(row.kind, row.cabinetName, row.proposed),
  }));

/** The rows whose number is not what `baseline` gives: the edits the request carries. */
export function numberEdits(
  rows: readonly CertificateNumberRow[],
  baseline: (row: CertificateNumberRow) => number,
): CertificateNumberEdit[] {
  return rows
    .filter((row) => row.number !== baseline(row))
    .map((row) => ({ featureId: row.featureId, number: row.number }));
}

/** On a draft the baseline is the proposal. */
export const proposedBaseline = (row: CertificateNumberRow): number => row.proposed;

/** The other row whose number changed when `featureId` was typed (a swap), else null. */
export function swappedWith(
  before: readonly CertificateNumberRow[],
  after: readonly CertificateNumberRow[],
  featureId: string,
): CertificateNumberRow | null {
  const changed = after.filter(
    (row, index) => row.featureId !== featureId && row.number !== before[index]?.number,
  );
  return changed[0] ?? null;
}

export const PROBLEM_MESSAGES: Record<CertificateNumberProblem['problem'], MessageKey> = {
  DUPLICATE: 'certificates.checks.numberProblem.DUPLICATE',
  OUT_OF_SEQUENCE: 'certificates.checks.numberProblem.OUT_OF_SEQUENCE',
};

/** Problem of each row, from the rows as they stand now. */
export function problemsByFeature(
  rows: readonly CertificateNumberRow[],
): Map<string, CertificateNumberProblem['problem']> {
  return new Map(certificateNumberProblems([...rows]).map((p) => [p.featureId, p.problem]));
}
