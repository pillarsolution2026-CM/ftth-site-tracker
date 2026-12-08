import {
  CERTIFICATE_DOCUMENT_LABEL_KEYS,
  CERTIFICATE_DOCUMENT_LABELS,
  CERTIFICATE_DOCUMENT_REQUIRED_LABELS,
  CERTIFICATE_DOCUMENT_SITE_WORDS,
  documentSiteWord,
  normaliseDocumentLabel,
  type CertificateDocumentLabel,
  type CertificateDocumentType,
} from '@ftth/shared';

/**
 * ADR-064: finding the places of a Word part (word/document.xml, headers, footers) and writing
 * the values into them. Pure string work on the part's XML, paragraph by paragraph.
 *
 * A PLACE: a label (matched on the normalised text of the paragraph) followed, after at most 20
 * normalised characters (spaces, «:», «رقم», «الأعمال رقم» …), by brackets «( … )» or a run of
 * dots. The value replaces the brackets' content or the dots. The edit runs across run
 * boundaries: the value goes into the `<w:t>` where the replaced text starts, the replaced
 * characters are removed from the `<w:t>` elements after it, and every other byte is untouched.
 *
 * ADR-076: the `sites` label is the plural «مواقع» or the singular «موقع» (a word of its own, «ب» /
 * «ل» joined before it at most); when the document is made the word itself becomes «موقع» for one
 * site and «مواقع» for more, the letters joined before it kept.
 */

/** At most this many normalised characters between the label and its brackets / dots. */
export const MAX_GAP = 20;

/** Bounds of ADR-069: a part larger than this, or a paragraph repeating labels more, is refused. */
export const MAX_PART_CHARS = 5_000_000;
const MAX_PARAGRAPH_CHARS = 100_000;
const MAX_MATCHES_PER_PARAGRAPH = 20_000;
const MAX_PLACES_PER_PART = 20_000;

/** A part of the document is too big or too repetitive to scan (the adapter maps it to a 400). */
export class WordPartTooComplexError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WordPartTooComplexError';
  }
}

export type DocumentValues = Partial<Record<CertificateDocumentLabel, string>> & {
  /** Number of sites written in `sites`: the sites word follows it (ADR-076). Absent: it stays. */
  siteCount?: number;
};

/** One place found in the text of a paragraph: the replaced range is [start, end) of the text. */
export interface TextPlace {
  label: CertificateDocumentLabel;
  start: number;
  end: number;
  /** `sites` only: the range of the word «موقع» / «مواقع» itself (without the letters before it). */
  word?: { start: number; end: number };
}

const OPEN = new Set(['(', '（']);
const CLOSE = new Set([')', '）']);
const DOT = new Set(['.', '…']);

interface NormalisedText {
  /** Concatenated normalised characters. */
  text: string;
  /** Index into `text` where the normalised form of original character i starts (length n + 1). */
  startOf: number[];
}

/** Normalises character by character, so every normalised character maps back to its original. */
function normalise(original: string): NormalisedText {
  const pieces: string[] = [];
  let length = 0;
  const startOf: number[] = [];
  const cache = new Map<string, string>(); // a paragraph uses few distinct characters
  for (const char of original) {
    // `for … of` walks code points; give every UTF-16 unit of the point the same start.
    for (let unit = 0; unit < char.length; unit++) startOf.push(length);
    let normalised = cache.get(char);
    if (normalised === undefined) {
      normalised = normaliseDocumentLabel(char);
      cache.set(char, normalised);
    }
    pieces.push(normalised);
    length += normalised.length;
  }
  const text = pieces.join('');
  startOf.push(text.length);
  return { text, startOf };
}

interface LabelMatch {
  label: CertificateDocumentLabel;
  /** Normalised positions [from, to). */
  from: number;
  to: number;
  /** Original index of the label's first character and just after its last one. */
  originalStart: number;
  originalEnd: number;
}

/** What each label is searched by; `whole` = only as a word of its own (see isWholeSiteWord). */
const NEEDLES: readonly { label: CertificateDocumentLabel; needle: string; whole: boolean }[] = [
  ...CERTIFICATE_DOCUMENT_LABEL_KEYS.map((label) => ({
    label,
    needle: normaliseDocumentLabel(CERTIFICATE_DOCUMENT_LABELS[label]),
    whole: false,
  })),
  {
    label: 'sites' as const,
    needle: normaliseDocumentLabel(CERTIFICATE_DOCUMENT_SITE_WORDS.one),
    whole: true,
  },
];

/** Harakat, Quranic marks and tatweel: part of the word they sit in. */
const MARK = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/;
const LETTER = /\p{L}/u;
/** Letters the owner writes joined before the singular word: «بموقع», «لموقع». */
const JOINED_BEFORE = new Set(['ب', 'ل']);

/**
 * The singular «موقع» counts only as a word of its own, with «ب» or «ل» joined before it at most:
 * «موقع», «بموقع», «لموقع», «في موقع», but not «الموقع أدناه», «الموقعين» or «موقعه».
 */
function isWholeSiteWord(original: string, start: number, end: number): boolean {
  let after = end;
  while (after < original.length && MARK.test(original.charAt(after))) after++;
  if (after < original.length && LETTER.test(original.charAt(after))) return false;
  let before = start - 1;
  while (before >= 0 && MARK.test(original.charAt(before))) before--;
  if (before >= 0 && JOINED_BEFORE.has(original.charAt(before))) {
    before--;
    while (before >= 0 && MARK.test(original.charAt(before))) before--;
  }
  return before < 0 || !LETTER.test(original.charAt(before));
}

function labelMatches(original: string, norm: NormalisedText): LabelMatch[] {
  const matches: LabelMatch[] = [];
  const originalIndexOf = (position: number): number => {
    // First original index whose normalised start is > position, minus one (binary search:
    // `startOf` never decreases).
    let low = 0;
    let high = norm.startOf.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((norm.startOf[middle] ?? 0) > position) high = middle;
      else low = middle + 1;
    }
    return low - 1;
  };
  for (const { label, needle, whole } of NEEDLES) {
    if (needle === '') continue;
    let from = norm.text.indexOf(needle);
    while (from >= 0) {
      const to = from + needle.length;
      if (matches.length >= MAX_MATCHES_PER_PARAGRAPH) {
        throw new WordPartTooComplexError(
          'A paragraph of the document repeats the labels too often',
        );
      }
      const originalStart = originalIndexOf(from);
      const originalEnd = originalIndexOf(to - 1) + 1;
      if (!whole || isWholeSiteWord(original, originalStart, originalEnd)) {
        matches.push({ label, from, to, originalStart, originalEnd });
      }
      from = norm.text.indexOf(needle, to);
    }
  }
  return matches.sort((a, b) => a.from - b.from);
}

/**
 * The places of every label in the text of one paragraph (see the module comment). A place never
 * overlaps another: the scan for a label ends where the next label of the text begins.
 */
export function findPlaces(original: string): TextPlace[] {
  if (original.length > MAX_PARAGRAPH_CHARS) {
    throw new WordPartTooComplexError('A paragraph of the document is too long to read');
  }
  const norm = normalise(original);
  const matches = labelMatches(original, norm);
  const places: TextPlace[] = [];
  let lastEnd = 0;
  let lastClose = -1;
  for (let at = original.length - 1; at >= 0 && lastClose < 0; at--) {
    if (CLOSE.has(original.charAt(at))) lastClose = at;
  }
  for (const match of matches) {
    if (match.originalStart < lastEnd) continue; // inside a place already taken
    // Matches are sorted by `from`: the next label that starts at or after this one's end.
    let low = 0;
    let high = matches.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((matches[middle]?.from ?? 0) >= match.to) high = middle;
      else low = middle + 1;
    }
    const limit = Math.min(norm.text.length + 1, matches[low]?.from ?? Infinity);
    const place = scanFrom(original, norm, match, limit, lastClose);
    if (place && place.start >= lastEnd) {
      if (place.label === 'sites') {
        place.word = { start: match.originalStart, end: match.originalEnd };
      }
      places.push(place);
      lastEnd = place.end;
    }
  }
  return places;
}

function scanFrom(
  original: string,
  norm: NormalisedText,
  match: LabelMatch,
  limit: number,
  lastClose: number,
): TextPlace | null {
  for (let i = match.originalEnd; i < original.length; i++) {
    const char = original.charAt(i);
    if (OPEN.has(char)) {
      if (lastClose <= i) return null; // no closing bracket anywhere after this one
      let close = i + 1;
      while (close < original.length && !CLOSE.has(original.charAt(close))) close++;
      return close < original.length ? { label: match.label, start: i + 1, end: close } : null;
    }
    if (DOT.has(char)) {
      let end = i;
      let dots = 0;
      while (end < original.length && DOT.has(original.charAt(end))) {
        dots += original.charAt(end) === '…' ? 3 : 1;
        end++;
      }
      return dots >= 2 ? { label: match.label, start: i, end } : null;
    }
    const at = norm.startOf[i] ?? 0;
    const next = norm.startOf[i + 1] ?? at;
    if (next > at && at >= limit) return null; // a character of the next label
    if (next - match.to > MAX_GAP) return null;
  }
  return null;
}

// ---------- XML paragraphs ----------

const isSpace = (code: number): boolean =>
  code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;

/**
 * Calls `change` on every `<w:p …>…</w:p>` (up to the first closing tag after the opening one;
 * a self-closing `<w:p/>` is not one). One forward pass: the position of the next `>` and of the
 * next `</w:p>` are reused, so a hostile run of openings costs linear time.
 */
function mapParagraphs(xml: string, change: (paragraph: string) => string): string {
  let out = '';
  let cursor = 0;
  let from = 0;
  let tagEnd = -1;
  let close = -1;
  for (;;) {
    const start = xml.indexOf('<w:p', from);
    if (start < 0) break;
    const next = xml.charCodeAt(start + 4);
    if (next !== 0x3e && !isSpace(next)) {
      from = start + 4;
      continue;
    }
    if (tagEnd < start + 4) {
      tagEnd = xml.indexOf('>', start + 4);
      if (tagEnd < 0) break;
    }
    if (xml.charCodeAt(tagEnd - 1) === 0x2f) {
      from = start + 4; // self-closing
      continue;
    }
    if (close < tagEnd + 1) {
      close = xml.indexOf('</w:p>', tagEnd + 1);
      if (close < 0) break; // no paragraph can close any more
    }
    const end = close + 6;
    out += xml.slice(cursor, start) + change(xml.slice(start, end));
    cursor = end;
    from = end;
  }
  return out + xml.slice(cursor);
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

function decodeXml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (entity) => {
    const known = ENTITIES[entity];
    if (known !== undefined) return known;
    const code = entity.startsWith('&#x')
      ? Number.parseInt(entity.slice(3, -1), 16)
      : Number.parseInt(entity.slice(2, -1), 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : entity;
  });
}

/** Characters XML 1.0 cannot hold (controls, U+FFFE / U+FFFF, lone surrogates) are dropped. */
const XML_ILLEGAL =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function escapeXml(text: string): string {
  return text
    .replace(XML_ILLEGAL, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface TextNode {
  /** Offset of the whole `<w:t …>…</w:t>` element in the paragraph XML. */
  from: number;
  to: number;
  attrs: string;
  text: string;
  changed: boolean;
}

function textNodesOf(paragraph: string): TextNode[] {
  const nodes: TextNode[] = [];
  let from = 0;
  let tagEnd = -1;
  for (;;) {
    const start = paragraph.indexOf('<w:t', from);
    if (start < 0) break;
    const next = paragraph.charCodeAt(start + 4);
    if (next !== 0x3e && !isSpace(next)) {
      from = start + 4; // <w:tab/>, <w:tbl> …
      continue;
    }
    if (tagEnd < start + 4) {
      tagEnd = paragraph.indexOf('>', start + 4);
      if (tagEnd < 0) break;
    }
    const contentEnd = paragraph.indexOf('<', tagEnd + 1);
    if (contentEnd < 0) break;
    if (paragraph.charCodeAt(tagEnd - 1) === 0x2f || !paragraph.startsWith('</w:t>', contentEnd)) {
      from = start + 4; // self-closing, or not a plain text element
      continue;
    }
    nodes.push({
      from: start,
      to: contentEnd + 6,
      attrs: paragraph.slice(start + 4, tagEnd),
      text: decodeXml(paragraph.slice(tagEnd + 1, contentEnd)),
      changed: false,
    });
    from = contentEnd + 6;
  }
  return nodes;
}

const joined = (nodes: readonly TextNode[]): string => nodes.map((node) => node.text).join('');

/** Replaces [start, end) of the paragraph text (spread over `nodes`) by `value`, in place. */
function replaceRange(
  nodes: TextNode[],
  starts: readonly number[],
  start: number,
  end: number,
  value: string,
): void {
  // `starts[i]` is where node i began before any edit; the places are applied last first, so
  // the nodes up to the end of this place still begin there. Binary search for the first node
  // that can reach `start`, then walk until the nodes begin at or after `end`.
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle + 1] ?? 0) >= start) high = middle;
    else low = middle + 1;
  }
  let written = false;
  for (let index = low; index < nodes.length; index++) {
    const node = nodes[index] as TextNode;
    const nodeStart = starts[index] ?? 0;
    if (nodeStart >= end) break;
    const nodeEnd = nodeStart + node.text.length;
    // The value goes where the replaced text starts; for an empty range, after the character
    // before it (inside the opening bracket's node).
    const holdsStart =
      start < end ? start >= nodeStart && start < nodeEnd : start > nodeStart && start <= nodeEnd;
    if (!written && holdsStart) {
      const from = Math.min(Math.max(start - nodeStart, 0), node.text.length);
      const to = Math.min(Math.max(end - nodeStart, 0), node.text.length);
      node.text = node.text.slice(0, from) + value + node.text.slice(to);
      node.changed = true;
      written = true;
      continue;
    }
    if (end > nodeStart && start < nodeEnd) {
      const from = Math.max(start - nodeStart, 0);
      const to = Math.min(end - nodeStart, node.text.length);
      node.text = node.text.slice(0, from) + node.text.slice(to);
      node.changed = true;
    }
  }
}

function serialiseNode(node: TextNode): string {
  const needsPreserve = /^\s|\s$/.test(node.text) && !/xml:space\s*=/.test(node.attrs);
  const attrs = needsPreserve ? `${node.attrs} xml:space="preserve"` : node.attrs;
  return `<w:t${attrs}>${escapeXml(node.text)}</w:t>`;
}

function fillParagraph(
  paragraph: string,
  values: DocumentValues,
  found: Set<CertificateDocumentLabel>,
  counter: { places: number },
): string {
  const nodes = textNodesOf(paragraph);
  if (nodes.length === 0) return paragraph;
  const text = joined(nodes);
  const places = findPlaces(text);
  if (places.length === 0) return paragraph;
  const siteWord = values.siteCount === undefined ? null : documentSiteWord(values.siteCount);
  counter.places += places.length;
  if (counter.places > MAX_PLACES_PER_PART) {
    throw new WordPartTooComplexError('The document has too many places to fill');
  }
  const starts = [0];
  for (const node of nodes) starts.push((starts[starts.length - 1] ?? 0) + node.text.length);
  // Last place first, and in a place its value before its word: the offsets of the earlier
  // ranges stay valid.
  for (const place of [...places].reverse()) {
    found.add(place.label);
    const value = values[place.label];
    if (value !== undefined) replaceRange(nodes, starts, place.start, place.end, value);
    const word = place.word;
    if (
      word &&
      siteWord !== null &&
      normaliseDocumentLabel(text.slice(word.start, word.end)) !== normaliseDocumentLabel(siteWord)
    ) {
      replaceRange(nodes, starts, word.start, word.end, siteWord);
    }
  }
  let out = '';
  let cursor = 0;
  for (const node of nodes) {
    out += paragraph.slice(cursor, node.from);
    out += node.changed ? serialiseNode(node) : paragraph.slice(node.from, node.to);
    cursor = node.to;
  }
  return out + paragraph.slice(cursor);
}

/**
 * Writes `values` into the places of one Word part. A label with no value in `values` is only
 * reported as found. Everything outside the changed `<w:t>` elements is returned byte-identical.
 */
export function fillPartXml(
  xml: string,
  values: DocumentValues,
): { xml: string; found: CertificateDocumentLabel[] } {
  if (xml.length > MAX_PART_CHARS) {
    throw new WordPartTooComplexError('A part of the document is too large to read');
  }
  const found = new Set<CertificateDocumentLabel>();
  const counter = { places: 0 };
  const out = mapParagraphs(xml, (paragraph) => fillParagraph(paragraph, values, found, counter));
  return { xml: out, found: CERTIFICATE_DOCUMENT_LABEL_KEYS.filter((label) => found.has(label)) };
}

/** The labels that have a place in the part (nothing is written). */
export function findLabelsInPartXml(xml: string): CertificateDocumentLabel[] {
  return fillPartXml(xml, {}).found;
}

/** The labels of the type that the template does not have a place for. */
export function missingLabels(
  type: CertificateDocumentType,
  found: readonly CertificateDocumentLabel[],
): CertificateDocumentLabel[] {
  return CERTIFICATE_DOCUMENT_REQUIRED_LABELS[type].filter((label) => !found.includes(label));
}

/** Union of the labels found in several parts, in the contract's label order. */
export function unionLabels(
  parts: readonly (readonly CertificateDocumentLabel[])[],
): CertificateDocumentLabel[] {
  const all = new Set(parts.flat());
  return CERTIFICATE_DOCUMENT_LABEL_KEYS.filter((label) => all.has(label));
}

/** Arabic names of the types, used in file names. */
export const DOCUMENT_TYPE_FILE_NAMES: Record<CertificateDocumentType, string> = {
  warranty: 'شهادة-الضمان',
  sectorLetter: 'الخطاب-لرئيس-القطاع',
  handover: 'شهادة-التسليم-الابتدائي',
};

export function documentFileName(
  type: CertificateDocumentType,
  certificateNumber: number,
  ext: 'docx' | 'pdf',
): string {
  return `${DOCUMENT_TYPE_FILE_NAMES[type]}-مستخلص-${certificateNumber}.${ext}`;
}

/** The values written into a document, from the frozen version and the work order. */
export function documentValues(input: {
  certificateNumber: number;
  workOrderNumber: string;
  central: string | null;
  governorate: string | null;
  siteNames: readonly string[];
  totalBeforeVat: string;
  formatTotal: (decimal: string) => string;
}): Record<CertificateDocumentLabel, string> & { siteCount: number } {
  return {
    siteCount: input.siteNames.length,
    certificateNumber: String(input.certificateNumber),
    workOrder: input.workOrderNumber,
    central: input.central ?? '',
    governorate: input.governorate ?? '',
    sites: input.siteNames.join(' – '),
    total: input.formatTotal(input.totalBeforeVat),
  };
}
