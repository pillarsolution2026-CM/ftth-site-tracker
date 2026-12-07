/**
 * A calendar day picked part by part (day, month, year). Plain `YYYY-MM-DD` strings, no time
 * zone: the day the person picks is the day sent.
 */

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The parts of a real `YYYY-MM-DD` day, else null. */
export function splitDate(value: string): DateParts | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM-DD`; a day past the month's end becomes its last day (31 → 30 in April). */
export function joinDate({ year, month, day }: DateParts): string {
  return `${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;
}

/** The day kept inside [min, max] when they are given (plain string order of `YYYY-MM-DD`). */
export function clampDate(value: string, min?: string, max?: string): string {
  if (min && value < min) return min;
  if (max && value > max) return max;
  return value;
}

/** One part changed; the result stays a real day within [min, max]. */
export function changePart(
  current: DateParts,
  part: keyof DateParts,
  value: number,
  limits: { min?: string; max?: string } = {},
): string {
  return clampDate(joinDate({ ...current, [part]: value }), limits.min, limits.max);
}

/** The years offered: around `around`, never past the limits. */
export function yearChoices(around: number, limits: { min?: string; max?: string } = {}): number[] {
  const from = limits.min ? Number(limits.min.slice(0, 4)) : around - 10;
  const to = limits.max ? Number(limits.max.slice(0, 4)) : around + 10;
  const first = Math.max(from, around - 10);
  const last = Math.min(to, around + 10);
  const years: number[] = [];
  for (let year = first; year <= last; year += 1) years.push(year);
  return years;
}
