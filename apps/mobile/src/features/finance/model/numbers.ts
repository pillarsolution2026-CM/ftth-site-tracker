import {
  certificateNumberCode,
  certificateNumberProblems,
  withNumberTyped,
  type CertificateNumberEdit,
  type CertificateNumberProblem,
  type CertificateNumberRow,
} from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';

export const NUMBER_MAX = 9999;

/** Arabic-Indic digits typed on a phone read as the Latin ones. */
const latinDigits = (text: string): string =>
  text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));

/** A typed number: a whole number 1…9999, else null (the field says so). */
export function parseNumber(text: string): number | null {
  const value = latinDigits(text).trim();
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

/** Rows by site and cabinet, in the order the server sends them. */
export function groupNumberRows(rows: readonly CertificateNumberRow[]): NumberGroup[] {
  const groups: NumberGroup[] = [];
  for (const row of rows) {
    const key = `${row.siteId}::${row.cabinetName}`;
    const found = groups.find((group) => group.key === key);
    if (found) found.rows.push(row);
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

/** The rows whose number is not the baseline's: the edits a request carries. */
export function numberEdits(
  rows: readonly CertificateNumberRow[],
  baseline: (row: CertificateNumberRow) => number,
): CertificateNumberEdit[] {
  return rows
    .filter((row) => row.number !== baseline(row))
    .map((row) => ({ featureId: row.featureId, number: row.number }));
}

export const proposedBaseline = (row: CertificateNumberRow): number => row.proposed;

export interface TypedResult {
  rows: CertificateNumberRow[];
  /** The other element that took the old number (a swap), else null. */
  swappedWith: CertificateNumberRow | null;
}

/** One number typed: the element that held it takes the old one (`withNumberTyped`). */
export function typeNumber(
  rows: readonly CertificateNumberRow[],
  featureId: string,
  number: number,
): TypedResult {
  const next = withNumberTyped(rows, featureId, number);
  const swapped = next.find(
    (row, index) => row.featureId !== featureId && row.number !== rows[index]?.number,
  );
  return { rows: next, swappedWith: swapped ?? null };
}

/** Problem of each row, from the rows as they stand now. */
export function problemsByFeature(
  rows: readonly CertificateNumberRow[],
): Map<string, CertificateNumberProblem['problem']> {
  return new Map(certificateNumberProblems([...rows]).map((p) => [p.featureId, p.problem]));
}

/** The numbers a server refusal (409 NUMBERS_INVALID) says are wrong. */
export const numbersRefused = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 409 &&
  (error.details as { reason?: unknown } | undefined)?.reason === 'NUMBERS_INVALID';
