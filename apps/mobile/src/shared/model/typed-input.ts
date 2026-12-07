/**
 * Cleaning of dates and whole numbers typed on a phone, before they are checked.
 *
 * An iPhone keyboard on an Arabic (RTL) page can slip invisible direction marks into a
 * left-to-right field, write Arabic-Indic digits, or turn a hyphen into a dash. The person sees
 * a correct value and still gets «تاريخ غير صحيح». These helpers remove what cannot be seen and
 * read the digits; they never guess a day-first date (06/12/2026 stays refused).
 */

/** Invisible format characters: direction marks, embeddings, isolates, zero-width, BOM, spaces. */
const INVISIBLE = /[\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]/g;
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';
/** Hyphen look-alikes, slash and dot used between year, month and day. */
const SEPARATOR = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D/.]/g;

function latinDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(EXTENDED_ARABIC_INDIC.indexOf(digit)));
}

/** A whole number as typed: invisible marks dropped, Arabic digits read. Not checked here. */
export function cleanWholeNumberInput(raw: string): string {
  return latinDigits(raw.replace(INVISIBLE, ''));
}

/**
 * A calendar date typed year first (2026-12-06, 2026/12/6, ٢٠٢٦-١٢-٠٦…) as `YYYY-MM-DD`,
 * or null when it is not a real day in that order.
 *
 * `shortParts: false` is for a field checked while typing: «2026-10-3» is then still being
 * typed (on its way to 2026-10-30), not the 3rd.
 */
export function cleanDateInput(
  raw: string,
  { shortParts = true }: { shortParts?: boolean } = {},
): string | null {
  const value = latinDigits(raw.replace(INVISIBLE, '')).replace(SEPARATOR, '-');
  const pattern = shortParts ? /^(\d{4})-(\d{1,2})-(\d{1,2})$/ : /^(\d{4})-(\d{2})-(\d{2})$/;
  const match = pattern.exec(value);
  if (!match) return null;
  const [, year, month, day] = match as unknown as [string, string, string, string];
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * The date cleaned when it reads as one, else the text without its invisible marks (so the
 * check still refuses it, and a field holding only marks counts as empty).
 */
export function dateOrAsTyped(raw: string): string {
  return cleanDateInput(raw) ?? raw.replace(INVISIBLE, '');
}
