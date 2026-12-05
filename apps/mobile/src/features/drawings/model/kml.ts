import { strFromU8, unzipSync } from 'fflate';

/** A Point placemark of a KML / KMZ (ADR-035: input only, never exported). */
export interface Placemark {
  /** Unique within the file (index-based). */
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export type KmlError = 'unreadable' | 'noPoints';
export type KmlResult = { ok: true; placemarks: Placemark[] } | { ok: false; error: KmlError };

/** Placemarks read from one file are capped so a huge export cannot freeze the phone. */
export const MAX_PLACEMARKS = 2000;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decode(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) {
        return String.fromCodePoint(parseInt(code.slice(2), 16));
      }
      if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? whole;
    });
}

/** The text of the first `<tag>` (any namespace prefix) directly in `xml`, or null. */
function firstTag(xml: string, tag: string): string | null {
  const match = new RegExp(
    `<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`,
    'i',
  ).exec(xml);
  return match ? (match[1] ?? '') : null;
}

/**
 * The Point placemarks of a KML document, as the web reads them (lines and polygons skipped).
 * The phone has no XML parser, so the document is read by its tags; a file that does not look
 * like KML at all is unreadable.
 */
export function parseKml(text: string): KmlResult {
  if (!/<(?:\w+:)?kml[\s>]/i.test(text) && !/<(?:\w+:)?Placemark[\s>]/i.test(text)) {
    return { ok: false, error: 'unreadable' };
  }
  const placemarks: Placemark[] = [];
  const blocks = text.match(/<(?:\w+:)?Placemark[\s>][\s\S]*?<\/(?:\w+:)?Placemark>/gi) ?? [];
  blocks.forEach((block, index) => {
    if (placemarks.length >= MAX_PLACEMARKS) return;
    const point = firstTag(block, 'Point');
    const coords = point === null ? null : firstTag(point, 'coordinates');
    if (!coords) return;
    // "lon,lat[,alt]": the first tuple.
    const [lonText, latText] = decode(coords).trim().split(/\s+/)[0]?.split(',') ?? [];
    const lon = Number(lonText);
    const lat = Number(latText);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    // The placemark's own name: the first <name> outside its geometry and extended data.
    const head = block.replace(
      /<(?:\w+:)?(Point|LineString|Polygon|ExtendedData|MultiGeometry)[\s>][\s\S]*?<\/(?:\w+:)?\1>/gi,
      '',
    );
    const name = decode(firstTag(head, 'name') ?? '').trim();
    placemarks.push({ id: `p${String(index)}`, name, lat, lon });
  });
  return placemarks.length > 0 ? { ok: true, placemarks } : { ok: false, error: 'noPoints' };
}

const rank = (name: string) => (name.toLowerCase().endsWith('doc.kml') ? 0 : 1);

/** A .kml or .kmz file: a KMZ is a zip holding `doc.kml` (the zip signature decides). */
export function readKmlBytes(bytes: Uint8Array): KmlResult {
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    try {
      return parseKml(strFromU8(bytes));
    } catch {
      return { ok: false, error: 'unreadable' };
    }
  }
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (file) => file.name.toLowerCase().endsWith('.kml') });
  } catch {
    return { ok: false, error: 'unreadable' };
  }
  const names = Object.keys(files).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const first = names[0];
  const data = first ? files[first] : undefined;
  return data ? parseKml(strFromU8(data)) : { ok: false, error: 'unreadable' };
}
