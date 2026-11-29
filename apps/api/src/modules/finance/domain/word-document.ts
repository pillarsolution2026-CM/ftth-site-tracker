import {
  CERTIFICATE_DOCUMENT_LABEL_KEYS,
  CERTIFICATE_DOCUMENT_LABELS,
  CERTIFICATE_DOCUMENT_REQUIRED_LABELS,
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
 */

/** At most this many normalised characters between the label and its brackets / dots. */
export const MAX_GAP = 20;

export type DocumentValues = Partial<Record<CertificateDocumentLabel, string>>;

/** One place found in the text of a paragraph: the replaced range is [start, end) of the text. */
export interface TextPlace {
  label: CertificateDocumentLabel;
  start: number;
  end: number;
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
  let text = '';
  const startOf: number[] = [];
  for (const char of original) {
    // `for … of` walks code points; give every UTF-16 unit of the point the same start.
    for (let unit = 0; unit < char.length; unit++) startOf.push(text.length);
    text += normaliseDocumentLabel(char);
  }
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

function labelMatches(norm: NormalisedText): LabelMatch[] {
  const matches: LabelMatch[] = [];
  const originalIndexOf = (position: number): number => {
    // First original index whose normalised start is > position, minus one.
    let index = norm.startOf.findIndex((start) => start > position);
    if (index < 0) index = norm.startOf.length;
    return index - 1;
  };
  for (const label of CERTIFICATE_DOCUMENT_LABEL_KEYS) {
    const needle = normaliseDocumentLabel(CERTIFICATE_DOCUMENT_LABELS[label]);
    if (needle === '') continue;
    let from = norm.text.indexOf(needle);
    while (from >= 0) {
      const to = from + needle.length;
      matches.push({
        label,
        from,
        to,
        originalStart: originalIndexOf(from),
        originalEnd: originalIndexOf(to - 1) + 1,
      });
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
  const norm = normalise(original);
  const matches = labelMatches(norm);
  const places: TextPlace[] = [];
  let lastEnd = 0;
  for (const match of matches) {
    if (match.originalStart < lastEnd) continue; // inside a place already taken
    const limit = Math.min(
      norm.text.length + 1,
      ...matches.filter((other) => other.from >= match.to).map((other) => other.from),
    );
    const place = scanFrom(original, norm, match, limit);
    if (place && place.start >= lastEnd) {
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
): TextPlace | null {
  for (let i = match.originalEnd; i < original.length; i++) {
    const char = original.charAt(i);
    if (OPEN.has(char)) {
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

const PARAGRAPH = /<w:p(?=[\s>])[^>]*?(?<!\/)>[\s\S]*?<\/w:p>/g;
const TEXT_NODE = /<w:t(\s[^>]*?)?(?<!\/)>([^<]*)<\/w:t>/g;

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

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
  for (const m of paragraph.matchAll(TEXT_NODE)) {
    nodes.push({
      from: m.index,
      to: m.index + m[0].length,
      attrs: m[1] ?? '',
      text: decodeXml(m[2] ?? ''),
      changed: false,
    });
  }
  return nodes;
}

const joined = (nodes: readonly TextNode[]): string => nodes.map((node) => node.text).join('');

/** Replaces [start, end) of the paragraph text (spread over `nodes`) by `value`, in place. */
function replaceRange(nodes: TextNode[], start: number, end: number, value: string): void {
  let offset = 0;
  let written = false;
  for (const node of nodes) {
    const nodeStart = offset;
    const nodeEnd = offset + node.text.length;
    offset = nodeEnd;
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
): string {
  const nodes = textNodesOf(paragraph);
  if (nodes.length === 0) return paragraph;
  const places = findPlaces(joined(nodes));
  if (places.length === 0) return paragraph;
  // Last place first: the offsets of the earlier ones stay valid.
  for (const place of [...places].reverse()) {
    found.add(place.label);
    const value = values[place.label];
    if (value !== undefined) replaceRange(nodes, place.start, place.end, value);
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
  const found = new Set<CertificateDocumentLabel>();
  const out = xml.replace(PARAGRAPH, (paragraph) => fillParagraph(paragraph, values, found));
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
}): Record<CertificateDocumentLabel, string> {
  return {
    certificateNumber: String(input.certificateNumber),
    workOrder: input.workOrderNumber,
    central: input.central ?? '',
    governorate: input.governorate ?? '',
    sites: input.siteNames.join(' – '),
    total: input.formatTotal(input.totalBeforeVat),
  };
}
