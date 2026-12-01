import { assertPlainXml, isCustomXml, relationshipsOf } from './plain-xml.js';
import { AppError } from '../app-error.js';
import { readSafeZip, UnsafeFileError, writeStoredZip, yieldToLoop } from './safe-zip.js';

/**
 * What an .xlsx may hold before exceljs reads it (ADR-069). exceljs expands merges, defined names
 * and data validations cell by cell and creates a column object per `<col>` index: a few bytes
 * of XML can ask for billions of cells. Real workbooks (the owner's BOQ, invoice and materials
 * files) stay far below every number here.
 */
export const XLSX_LIMITS = {
  maxColumn: 1_024,
  maxRowIndex: 1_048_576,
  maxRowElements: 200_000,
  maxCells: 500_000,
  maxSharedStrings: 500_000,
  maxSheets: 256,
  maxMergeArea: 20_000,
  maxMergeAreaTotal: 50_000,
  maxMerges: 50_000,
  maxNames: 10_000,
  maxNameText: 8_192,
  /** A defined name or validation covering more cells than this is clipped (rows first). */
  maxRangeArea: 50_000,
  maxNameAreaTotal: 200_000,
  maxValidationAreaPerSheet: 100_000,
  maxValidationRefs: 1_000,
  maxColElements: 16_384,
} as const;

const tooComplex = (message: string) => new UnsafeFileError('FILE_TOO_COMPLEX', message);
const active = (message: string) => new UnsafeFileError('ACTIVE_CONTENT', message);

/** The caller-facing error of an unsafe file (422, `details.reason`). */
export function unsafeFileAppError(error: UnsafeFileError): AppError {
  return new AppError('UNSUPPORTED_FILE', error.message, { reason: error.reason }, 422);
}

/** A1 letters to the column number (A = 1); at most three letters. */
function columnNumber(letters: string): number {
  let value = 0;
  for (const char of letters) value = value * 26 + (char.charCodeAt(0) - 64);
  return value;
}

function columnLetters(index: number): string {
  let rest = index;
  let letters = '';
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    letters = String.fromCharCode(65 + digit) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

const RANGE = /(\$?)([A-Z]{1,3})(\$?)(\d{1,7}):(\$?)([A-Z]{1,3})(\$?)(\d{1,7})/g;
const SINGLE_RANGE = /^(\$?)([A-Z]{1,3})(\$?)(\d{1,7}):(\$?)([A-Z]{1,3})(\$?)(\d{1,7})$/;

interface Area {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}

const areaOf = (a: Area): number => (a.c2 - a.c1 + 1) * (a.r2 - a.r1 + 1);

/** The same top-left corner, cut to at most `maxArea` cells (width to 256 first, then height). */
function clip(area: Area, maxArea: number): Area {
  if (areaOf(area) <= maxArea) return area;
  const width = Math.min(area.c2 - area.c1 + 1, 256);
  const height = Math.max(1, Math.min(area.r2 - area.r1 + 1, Math.floor(maxArea / width)));
  return { c1: area.c1, r1: area.r1, c2: area.c1 + width - 1, r2: area.r1 + height - 1 };
}

function parseRange(match: RegExpMatchArray): Area & { abs: [string, string, string, string] } {
  const c1 = columnNumber(match[2] ?? '');
  const c2 = columnNumber(match[6] ?? '');
  const r1 = Number(match[4]);
  const r2 = Number(match[8]);
  return {
    c1: Math.min(c1, c2),
    c2: Math.max(c1, c2),
    r1: Math.min(r1, r2),
    r2: Math.max(r1, r2),
    abs: [match[1] ?? '', match[3] ?? '', match[5] ?? '', match[7] ?? ''],
  };
}

function formatRange(area: Area, abs: [string, string, string, string]): string {
  return `${abs[0]}${columnLetters(area.c1)}${abs[1]}${area.r1}:${abs[2]}${columnLetters(area.c2)}${abs[3]}${area.r2}`;
}

/** Defined names: ranges above the area cap are clipped; a name that stays too big is dropped. */
function sanitizeDefinedNames(xml: string): string {
  let names = 0;
  let totalArea = 0;
  return xml.replace(
    /<definedName\b[^<>]*>([^<]*)<\/definedName>/g,
    (element: string, text: string) => {
      names += 1;
      if (names > XLSX_LIMITS.maxNames) throw tooComplex('the workbook has too many defined names');
      if (text.length > XLSX_LIMITS.maxNameText) return '';
      let area = 0;
      const rewritten = text.replace(RANGE, (...parts: unknown[]) => {
        const match = parts.slice(0, 9) as unknown as RegExpMatchArray;
        const range = parseRange(match);
        const clipped = clip(range, XLSX_LIMITS.maxRangeArea);
        area += areaOf(clipped);
        return formatRange(clipped, range.abs);
      });
      totalArea += area;
      if (totalArea > XLSX_LIMITS.maxNameAreaTotal) return '';
      if (rewritten === text) return element;
      return (
        element.slice(0, element.length - text.length - '</definedName>'.length) +
        rewritten +
        '</definedName>'
      );
    },
  );
}

/** `sqref` lists of data validations: the same clipping, a budget per sheet. */
function sanitizeValidations(xml: string): string {
  let budget = XLSX_LIMITS.maxValidationAreaPerSheet;
  return xml.replace(
    /(<dataValidation\b[^<>]*?\bsqref=")([^"<>]*)(")/g,
    (_all: string, before: string, refs: string, after: string) => {
      const kept: string[] = [];
      const tokens = refs.split(/\s+/).filter(Boolean);
      if (tokens.length > XLSX_LIMITS.maxValidationRefs) {
        throw tooComplex('a data validation covers too many ranges');
      }
      for (const token of tokens) {
        const match = SINGLE_RANGE.exec(token);
        if (!match) {
          kept.push(token); // a single cell, or a whole column / row: exceljs does not expand these
          continue;
        }
        const range = parseRange(match);
        const clipped = clip(range, Math.min(XLSX_LIMITS.maxRangeArea, budget));
        budget -= areaOf(clipped);
        if (budget < 0) continue;
        kept.push(formatRange(clipped, range.abs).replace(/\$/g, ''));
      }
      return `${before}${kept.length > 0 ? kept.join(' ') : 'A1'}${after}`;
    },
  );
}

/** `<col max="4294967295">` makes exceljs build that many columns: clip to Excel's own last. */
function sanitizeCols(xml: string): string {
  let count = 0;
  return xml.replace(/<col\b[^<>]*>/g, (tag: string) => {
    count += 1;
    if (count > XLSX_LIMITS.maxColElements)
      throw tooComplex('the sheet has too many column definitions');
    return tag.replace(/\b(min|max)="(\d+)"/g, (_all: string, name: string, value: string) =>
      Number(value) > 16_384 ? `${name}="16384"` : `${name}="${value}"`,
    );
  });
}

interface SheetStats {
  cells: number;
}

async function checkSheet(xml: string, stats: SheetStats): Promise<void> {
  let rows = 0;
  for (const match of xml.matchAll(/<row(?=[\s/>])([^<>]*)>/g)) {
    rows += 1;
    if (rows > XLSX_LIMITS.maxRowElements) throw tooComplex('the sheet has too many rows');
    const index = /\br="(\d+)"/.exec(match[1] ?? '')?.[1];
    if (index !== undefined && Number(index) > XLSX_LIMITS.maxRowIndex) {
      throw tooComplex('the sheet has a row beyond the last row of Excel');
    }
    if (rows % 50_000 === 0) await yieldToLoop();
  }
  await yieldToLoop();
  let cells = 0;
  for (const match of xml.matchAll(/<c(?=[\s/>])([^<>]*)>/g)) {
    cells += 1;
    if (stats.cells + cells > XLSX_LIMITS.maxCells)
      throw tooComplex('the workbook has too many cells');
    const letters = /\br="([A-Z]{1,3})\d{1,7}"/.exec(match[1] ?? '')?.[1];
    if (letters !== undefined && columnNumber(letters) > XLSX_LIMITS.maxColumn) {
      throw tooComplex(`the sheet has a cell beyond column ${XLSX_LIMITS.maxColumn}`);
    }
    if (cells % 50_000 === 0) await yieldToLoop();
  }
  stats.cells += cells;
  await yieldToLoop();

  let merges = 0;
  let mergeArea = 0;
  for (const match of xml.matchAll(/<mergeCell\b[^<>]*?\bref="([^"<>]*)"/g)) {
    merges += 1;
    if (merges > XLSX_LIMITS.maxMerges) throw tooComplex('the sheet has too many merged ranges');
    const range = SINGLE_RANGE.exec(match[1] ?? '');
    if (!range) continue;
    const area = areaOf(parseRange(range));
    mergeArea += area;
    if (area > XLSX_LIMITS.maxMergeArea || mergeArea > XLSX_LIMITS.maxMergeAreaTotal) {
      throw tooComplex('the sheet has a merged range that is too large');
    }
  }
}

const EXTERNAL_OK =
  /\/(hyperlink|externalLinkPath|xlPathMissing|xlStartup|xlLibrary|xlAlternateStartup)$/i;
const ACTIVE_RELATIONSHIP =
  /(vbaProject|oleObject|ddeLink|oleLink|activeX|macrosheet|\/package$|ctrlProp|\/control$)/i;

function checkRelationships(name: string, xml: string): void {
  for (const { type, external } of relationshipsOf(name, xml)) {
    if (ACTIVE_RELATIONSHIP.test(type)) throw active(`${name} links an embedded or active object`);
    if (external && !EXTERNAL_OK.test(type)) {
      throw active(`${name} links an external resource other than a hyperlink`);
    }
  }
}

const ACTIVE_NAME = /(^|\/)vbaproject|^xl\/(embeddings|activex|ctrlprops|macrosheets)\//i;
const DOCTYPE = Buffer.from('<!DOCTYPE');
const ENTITY = Buffer.from('<!ENTITY');

/**
 * Checks and normalizes an .xlsx: every entry unpacked within the budgets, no macros, embedded
 * objects or DDE, no DTD, plain external-workbook links allowed, the dangerous ranges clipped,
 * and the result is a stored archive made from exactly what was checked. The caller gives that
 * to exceljs. Throws UnsafeFileError, or a plain Error for a file that is not a package at all.
 */
export async function prepareXlsx(file: Buffer): Promise<Buffer> {
  const files = await readSafeZip(file);
  const stats: SheetStats = { cells: 0 };
  let sheets = 0;

  for (const name of [...files.keys()]) {
    const data = files.get(name) as Buffer;
    const lower = name.toLowerCase();
    if (ACTIVE_NAME.test(name)) {
      throw active(`the workbook holds ${name} (macros or embedded objects)`);
    }
    if (/\.(xml|rels|vml)$/.test(lower)) {
      if (data.includes(DOCTYPE) || data.includes(ENTITY)) {
        throw active(`${name} declares a DTD`);
      }
      // Legacy drawings (VML) are HTML-like, custom XML is free data; nothing in them is checked by pattern.
      if (!lower.endsWith('.vml') && !isCustomXml(name)) await assertPlainXml(name, data);
    }
    if (name === '[Content_Types].xml') {
      if (/macroEnabled|vbaProject|activeX|oleObject/i.test(data.toString('utf8'))) {
        throw active('the workbook is macro-enabled or holds embedded objects');
      }
    } else if (lower.endsWith('.rels')) {
      checkRelationships(name, data.toString('utf8'));
    } else if (/^xl\/externalLinks\/[^/]+\.xml$/i.test(name)) {
      if (/<(ddeLink|oleLink)\b/.test(data.toString('utf8'))) {
        throw active('the workbook links to a DDE or OLE source');
      }
    } else if (name === 'xl/workbook.xml') {
      files.set(name, Buffer.from(sanitizeDefinedNames(data.toString('utf8'))));
    } else if (name === 'xl/sharedStrings.xml') {
      let strings = 0;
      for (let at = data.indexOf('<si', 0); at >= 0; at = data.indexOf('<si', at + 3)) {
        strings += 1;
        if (strings > XLSX_LIMITS.maxSharedStrings)
          throw tooComplex('the workbook has too many strings');
      }
    } else if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) {
      sheets += 1;
      if (sheets > XLSX_LIMITS.maxSheets) throw tooComplex('the workbook has too many sheets');
      const xml = data.toString('utf8');
      await checkSheet(xml, stats);
      const cols = sanitizeCols(xml);
      await yieldToLoop();
      files.set(name, Buffer.from(sanitizeValidations(cols)));
      await yieldToLoop();
    }
  }
  return writeStoredZip(files);
}

/** For adapters whose existing error shape is not UNSUPPORTED_FILE: reason and message only. */
export function isUnsafeFileError(error: unknown): error is UnsafeFileError {
  return error instanceof UnsafeFileError;
}
