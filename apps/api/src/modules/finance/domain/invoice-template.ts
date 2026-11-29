import {
  cellHasInvoiceLabel,
  INVOICE_TEMPLATE_LABEL_KEYS,
  INVOICE_TEMPLATE_LABELS,
  normaliseInvoiceLabel,
  type InvoiceTemplateLabel,
} from '@ftth/shared';
import { addressOf } from './invoice-formula.js';

/** A text cell of the template (merged areas: the top-left cell only), sheets and rows in order. */
export interface TemplateTextCell {
  row: number;
  column: number;
  text: string;
}

export interface TemplateSheetText {
  name: string;
  /** Row by row, left to right. */
  cells: readonly TemplateTextCell[];
}

export interface LabelPlace {
  label: InvoiceTemplateLabel;
  sheet: string;
  row: number;
  column: number;
  /** A1 address. */
  cell: string;
  text: string;
}

export interface FoundLabels {
  places: Partial<Record<InvoiceTemplateLabel, LabelPlace>>;
  missing: InvoiceTemplateLabel[];
}

const HEADER_LABELS: readonly InvoiceTemplateLabel[] = [
  'invoiceNumber',
  'workOrder',
  'site',
  'date',
  'central',
];

function placeOf(
  label: InvoiceTemplateLabel,
  sheet: TemplateSheetText,
  cell: TemplateTextCell,
): LabelPlace {
  return {
    label,
    sheet: sheet.name,
    row: cell.row,
    column: cell.column,
    cell: addressOf(cell.column, cell.row),
    text: cell.text,
  };
}

function firstIn(
  label: InvoiceTemplateLabel,
  sheets: readonly TemplateSheetText[],
  afterRow = 0,
): LabelPlace | undefined {
  for (const sheet of sheets) {
    const cell = sheet.cells.find((c) => c.row > afterRow && cellHasInvoiceLabel(c.text, label));
    if (cell) return placeOf(label, sheet, cell);
  }
  return undefined;
}

/**
 * Where the template holds each label (ADR-063 part 5-A): the first cell that holds it. The
 * sections are read in order on one sheet — installations after civil works, and the works total
 * («الاجمالي») is the first one AFTER the installations title (the column header «الاجمالي» above
 * the items is not it). The header labels are looked for on the invoice sheet first.
 */
export function findInvoiceLabels(sheets: readonly TemplateSheetText[]): FoundLabels {
  const places: FoundLabels['places'] = {};
  const civil = firstIn('civilSection', sheets);
  if (civil) {
    places.civilSection = civil;
    const invoiceSheet = sheets.filter((sheet) => sheet.name === civil.sheet);
    const installation = firstIn('installationSection', invoiceSheet, civil.row);
    if (installation) {
      places.installationSection = installation;
      const total = firstIn('total', invoiceSheet, installation.row);
      if (total) places.total = total;
    }
  }
  const ordered = civil
    ? [
        ...sheets.filter((sheet) => sheet.name === civil.sheet),
        ...sheets.filter((sheet) => sheet.name !== civil.sheet),
      ]
    : sheets;
  for (const label of HEADER_LABELS) {
    const place = firstIn(label, ordered);
    if (place) places[label] = place;
  }
  return {
    places,
    missing: INVOICE_TEMPLATE_LABEL_KEYS.filter((label) => places[label] === undefined),
  };
}

/** Length of the shortest start of `text` that holds the label (where the value goes after it). */
export function labelEnd(text: string, label: InvoiceTemplateLabel): number {
  const wanted = normaliseInvoiceLabel(INVOICE_TEMPLATE_LABELS[label]);
  for (let end = 1; end <= text.length; end += 1) {
    if (normaliseInvoiceLabel(text.slice(0, end)).includes(wanted)) return end;
  }
  return text.length;
}

/** The footer figures whose percentage the system writes into the client's formula. */
export type FooterRate = 'allowance' | 'vat';

/** Normalised words of the footer rows (owner 2026-11-29): «علاوة»; «ضريبة» / «القيمة المضافة». */
const FOOTER_WORDS: Record<FooterRate, readonly string[]> = {
  allowance: ['علاوة'].map(normaliseInvoiceLabel),
  vat: ['ضريبة', 'القيمة المضافة'].map(normaliseInvoiceLabel),
};

/**
 * The text cells after the works total (`afterRow`) whose text names the علاوة or the VAT, in row
 * order — the candidates for that figure's row; the first whose formula holds a rate is it.
 */
export function footerRateCells(
  sheet: TemplateSheetText,
  afterRow: number,
): Record<FooterRate, TemplateTextCell[]> {
  const after = sheet.cells.filter((cell) => cell.row > afterRow);
  const holds = (rate: FooterRate) => (cell: TemplateTextCell) => {
    const text = normaliseInvoiceLabel(cell.text);
    return FOOTER_WORDS[rate].some((word) => text.includes(word));
  };
  return { allowance: after.filter(holds('allowance')), vat: after.filter(holds('vat')) };
}
