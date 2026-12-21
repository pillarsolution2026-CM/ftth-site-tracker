import { normalizeDecimalInput } from '@ftth/shared';

/** A typed plain number (Arabic digits, «٫» and «.35» accepted); NaN when it is not one. */
export function parseTypedNumber(text: string): number {
  const value = normalizeDecimalInput(text);
  return value === '' ? Number.NaN : Number(value);
}

/**
 * Reads a typed or pasted Lat / Lon: decimal (`30.98`, `30,98`) or degrees-minutes-seconds as
 * Google Earth copies it (`30°59'4.22"N`, `30 59 4.22 N`, `N 30° 59.07'`). S and W make it negative.
 * Returns NaN when the text is not a coordinate.
 */
export function parseCoordinate(text: string): number {
  let s = text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/٫/g, '.')
    .replace(/[′’´`]/g, "'")
    .replace(/[″”]|''/g, '"')
    .replace(/º/g, '°')
    .toUpperCase();
  if (s === '') return Number.NaN;
  let sign = 1;
  const hemisphere = /^([NSEW])\s*|\s*([NSEW])$/.exec(s);
  if (hemisphere) {
    const letter = hemisphere[1] ?? hemisphere[2];
    if (letter === 'S' || letter === 'W') sign = -1;
    s = s.replace(hemisphere[0], '').trim();
    if (/[NSEW]/.test(s)) return Number.NaN;
  }
  if (s.startsWith('-')) {
    sign = -sign;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  // A lone decimal comma: «30,98».
  if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.');
  const parts = s
    .split(/\s*[°'"\s]\s*/)
    .filter((part) => part !== '')
    .map(Number);
  if (parts.length === 0 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) {
    return Number.NaN;
  }
  const [deg = 0, min = 0, sec = 0] = parts;
  if (parts.length > 1 && (min >= 60 || sec >= 60 || !Number.isInteger(deg))) return Number.NaN;
  if (parts.length > 2 && !Number.isInteger(min)) return Number.NaN;
  return sign * (deg + min / 60 + sec / 3600);
}

/**
 * A whole «Lat, Lon» pasted into one box (`30°59'4.22"N 32°46'59.70"E`, `30.98, 32.78`).
 * Null when the text is not two coordinates.
 */
export function parseCoordinatePair(text: string): { lat: number; lon: number } | null {
  const s = text.trim().toUpperCase();
  const byHemisphere = /^(.*?[NS])[\s,;]+(.*[EW])$/.exec(s) ?? /^([NS].*?)[\s,;]+([EW].*)$/.exec(s);
  const halves = byHemisphere
    ? [byHemisphere[1] ?? '', byHemisphere[2] ?? '']
    : (
        /^([-+]?\d+(?:\.\d+)?)\s*(?:;|,\s|\s)\s*([-+]?\d+(?:\.\d+)?)$/.exec(s) ??
        /^([-+]?\d+\.\d+),([-+]?\d+\.\d+)$/.exec(s)
      )?.slice(1, 3);
  if (!halves || halves.length !== 2) return null;
  const lat = parseCoordinate(halves[0] ?? '');
  const lon = parseCoordinate(halves[1] ?? '');
  return validLatLon(lat, lon) ? { lat, lon } : null;
}

export const validLatLon = (lat: number, lon: number) =>
  Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
