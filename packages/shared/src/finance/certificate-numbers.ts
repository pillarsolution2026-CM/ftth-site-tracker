import { boxCode } from '../cad/text-roles.js';
import type {
  CertificateNumberEdit,
  CertificateNumberKind,
  CertificateNumberProblem,
  CertificateNumberRow,
} from './certificate.schemas.js';

/**
 * The As-Built numbers a client certificate gives (ADR-097, owner 2026-12-26): in each cabinet the
 * boxes run 1, 2, 3… with no gap, and the رينج have numbers of their own, R1, R2… The system
 * proposes them when the certificate is made and the PM may change them. Pure and shared: the
 * server freezes what the screen shows.
 */

/** «1-4/3» for a box of cabinet 1-4, «R2» for a رينج. */
export function certificateNumberCode(
  kind: CertificateNumberKind,
  cabinetName: string,
  number: number,
): string {
  return kind === 'ring' ? `R${number}` : boxCode(cabinetName, String(number));
}

export interface ElementToNumber {
  readonly featureId: string;
  readonly siteId: string;
  readonly cabinetName: string;
  readonly kind: CertificateNumberKind;
  readonly planCode: string | null;
  /** As it stands: the number an earlier certificate gave, else the approved change, else the plan. */
  readonly code: string | null;
  /** `code` was given by an earlier certificate. */
  readonly issued: boolean;
}

/** «1-4/12» → 12, «R3» → 3; null when the code ends in no number. */
function numberIn(code: string | null): number | null {
  const found = /(\d{1,6})\s*$/.exec(code ?? '');
  return found === null ? null : Number(found[1]);
}

/** A code that says the kind it is («R3» is no box number; a رينج that was box 5 says no R). */
const saysKind = (kind: CertificateNumberKind, code: string | null): boolean =>
  code !== null && /^\s*R\s*\d+\s*$/i.test(code) === (kind === 'ring');

/**
 * The order the numbers are given in: what an earlier certificate numbered keeps its place, then
 * the order of the As-Plan, then what has no number.
 */
function order(a: ElementToNumber, b: ElementToNumber): number {
  const rank = (element: ElementToNumber): readonly number[] => {
    const own = saysKind(element.kind, element.code);
    return [
      element.issued && own ? 0 : own ? 1 : 2,
      numberIn(element.code) ?? Number.MAX_SAFE_INTEGER,
      numberIn(element.planCode) ?? Number.MAX_SAFE_INTEGER,
    ];
  };
  const [mine, theirs] = [rank(a), rank(b)];
  for (const [index, value] of mine.entries()) {
    const other = theirs[index] as number;
    if (value !== other) return value - other;
  }
  return a.featureId < b.featureId ? -1 : 1;
}

/**
 * The numbers of the elements, with the ones written by hand: these hold their numbers and the
 * others take what is left of 1…n, in order. By site, cabinet, boxes first, number.
 */
export function numberElements(
  elements: readonly ElementToNumber[],
  edits: readonly CertificateNumberEdit[] = [],
): CertificateNumberRow[] {
  const byHand = new Map(edits.map((edit) => [edit.featureId, edit.number]));
  const runs = new Map<string, ElementToNumber[]>();
  for (const element of elements) {
    const key = `${element.siteId}|${element.cabinetName}|${element.kind}`;
    const run = runs.get(key);
    if (run === undefined) runs.set(key, [element]);
    else run.push(element);
  }
  const rows: CertificateNumberRow[] = [];
  for (const run of runs.values()) {
    const sorted = [...run].sort(order);
    const taken = new Set(sorted.flatMap((element) => byHand.get(element.featureId) ?? []));
    let next = 0;
    const free = (): number => {
      do next += 1;
      while (taken.has(next));
      return next;
    };
    const numbered = sorted.map((element, index): CertificateNumberRow => {
      const number = byHand.get(element.featureId) ?? free();
      return {
        featureId: element.featureId,
        siteId: element.siteId,
        cabinetName: element.cabinetName,
        kind: element.kind,
        planCode: element.planCode,
        number,
        code: certificateNumberCode(element.kind, element.cabinetName, number),
        proposed: index + 1,
      };
    });
    rows.push(...numbered.sort((a, b) => a.number - b.number || a.proposed - b.proposed));
  }
  return rows;
}

/** What keeps the numbers from being issued: one number twice, or a number beyond 1…n. */
export function certificateNumberProblems(
  rows: readonly Pick<
    CertificateNumberRow,
    'featureId' | 'siteId' | 'cabinetName' | 'kind' | 'number'
  >[],
): CertificateNumberProblem[] {
  const runs = new Map<string, Map<number, string[]>>();
  const sizes = new Map<string, number>();
  const keyOf = (row: (typeof rows)[number]): string =>
    `${row.siteId}|${row.cabinetName}|${row.kind}`;
  for (const row of rows) {
    const key = keyOf(row);
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
    const run = runs.get(key) ?? new Map<number, string[]>();
    runs.set(key, run);
    run.set(row.number, [...(run.get(row.number) ?? []), row.featureId]);
  }
  return rows.flatMap((row): CertificateNumberProblem[] => {
    const key = keyOf(row);
    if ((runs.get(key)?.get(row.number)?.length ?? 0) > 1) {
      return [{ featureId: row.featureId, problem: 'DUPLICATE' }];
    }
    return row.number > (sizes.get(key) ?? 0)
      ? [{ featureId: row.featureId, problem: 'OUT_OF_SEQUENCE' }]
      : [];
  });
}

/**
 * The rows after one number is typed. Within 1…n the element that held it takes the old one, so
 * swapping two boxes is one step; anything else is kept as typed and told as a problem.
 */
export function withNumberTyped(
  rows: readonly CertificateNumberRow[],
  featureId: string,
  number: number,
): CertificateNumberRow[] {
  const row = rows.find((known) => known.featureId === featureId);
  if (row === undefined || row.number === number) return [...rows];
  const other = rows.find(
    (known) =>
      known.featureId !== featureId &&
      known.number === number &&
      known.kind === row.kind &&
      known.siteId === row.siteId &&
      known.cabinetName === row.cabinetName,
  );
  const put = (known: CertificateNumberRow, value: number): CertificateNumberRow => ({
    ...known,
    number: value,
    code: certificateNumberCode(known.kind, known.cabinetName, value),
  });
  return rows.map((known) =>
    known.featureId === featureId
      ? put(known, number)
      : known.featureId === other?.featureId
        ? put(known, row.number)
        : known,
  );
}
