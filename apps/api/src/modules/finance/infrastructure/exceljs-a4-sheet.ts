import type ExcelJS from 'exceljs';
import { exactNumberOrNull } from '../domain/invoice-formula.js';

/** Styles and blocks shared by the certificate's printed sheets (takeoff, materials). */

const thin = { style: 'thin' as const };
export const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
export const BOLD = { bold: true };
export const CENTER = {
  horizontal: 'center' as const,
  vertical: 'middle' as const,
  wrapText: true,
};
export const HEAD_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FFE7EEF7' },
};

/** A number cell when Excel keeps it exactly, else the exact text. */
export function quantityValue(value: string | null): ExcelJS.CellValue {
  if (value === null) return null;
  return exactNumberOrNull(value) ?? value;
}

/** Writes a text cell (a string is never read as a formula). */
export function writeText(
  sheet: ExcelJS.Worksheet,
  row: number,
  col: number,
  value: string,
  style: Partial<ExcelJS.Style> = {},
): void {
  const cell = sheet.getCell(row, col);
  cell.value = value;
  Object.assign(cell, style);
}

export function mergeColumns(
  sheet: ExcelJS.Worksheet,
  row: number,
  from: number,
  to: number,
): void {
  if (to > from) sheet.mergeCells(row, from, row, to);
}

/** The two signatures on `row` and `row + 1`: columns 1…mid and mid + 1…last. */
export function writeSignatures(
  sheet: ExcelJS.Worksheet,
  row: number,
  mid: number,
  last: number,
): void {
  const blank = 'الاسم : ....................   التوقيع : ....................';
  const pair = (rowNo: number, first: string, second: string, bold: boolean) => {
    const style = bold ? { font: BOLD, alignment: CENTER } : { alignment: CENTER };
    writeText(sheet, rowNo, 1, first, style);
    mergeColumns(sheet, rowNo, 1, mid);
    writeText(sheet, rowNo, mid + 1, second, style);
    mergeColumns(sheet, rowNo, mid + 1, last);
  };
  pair(row, 'عن الشركة المنفذة', 'عن العميل', true);
  pair(row + 1, blank, blank, false);
}

/** A4, one page wide, as many pages long as needed. */
export function a4PageSetup(orientation: 'portrait' | 'landscape'): Partial<ExcelJS.PageSetup> {
  return {
    paperSize: 9,
    orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  };
}
