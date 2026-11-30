import type { CertificateMaterialRow } from '@ftth/shared';
import ExcelJS from 'exceljs';
import type {
  MaterialsSheetHeader,
  MaterialsSheetWorkbook,
} from '../application/certificate-materials.ports.js';
import {
  a4PageSetup,
  BOLD,
  BORDER,
  CENTER,
  HEAD_FILL,
  mergeColumns,
  quantityValue,
  writeSignatures,
  writeText,
} from './exceljs-a4-sheet.js';

const TITLE = 'كشف المهمات المستخدمة بالمستخلص';
const COLUMNS = ['م', 'الصنف', 'الوحدة', 'الكمية', 'ملاحظات'] as const;
const WIDTHS = [13, 42, 14, 13, 18] as const;
const LAST = COLUMNS.length;
/** Characters that fit one line of a fact merged over the columns after its label. */
const WIDE_FACT_CHARS = 75;
const PAIR_FACT_CHARS = 25;
const LINE_HEIGHT = 16;

/** Codes and dates read left to right in the right-to-left sheet. */
const RTL = { horizontal: 'right', vertical: 'middle', wrapText: true } as const;
const LTR = { ...RTL, readingOrder: 'ltr' } as const;

interface Fact {
  label: string;
  value: string;
  alignment: typeof LTR | typeof RTL;
}

/**
 * The certificate's materials on one right-to-left A4 sheet (ADR-065 part 7-C): no prices, no
 * codes; quantities exact; the table's head repeats on every printed page.
 */
export class ExcelJsCertificateMaterials implements MaterialsSheetWorkbook {
  async write(
    rows: readonly CertificateMaterialRow[],
    header: MaterialsSheetHeader,
  ): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FTTH Site Tracker';
    const sheet = workbook.addWorksheet('كشف المهمات', { views: [{ rightToLeft: true }] });
    WIDTHS.forEach((width, i) => {
      sheet.getColumn(i + 1).width = width;
    });

    writeText(sheet, 1, 1, TITLE, { font: { bold: true, size: 14 }, alignment: CENTER });
    mergeColumns(sheet, 1, 1, LAST);

    // Excel never fits the height of a row to its merged cells.
    const fitRow = (row: number, length: number, perLine: number) => {
      sheet.getRow(row).height = LINE_HEIGHT * Math.max(1, Math.ceil(length / perLine));
    };
    const label = (row: number, col: number, text: string) =>
      writeText(sheet, row, col, text, { font: BOLD, alignment: RTL });
    const wide = (row: number, name: string, value: string) => {
      label(row, 1, name);
      writeText(sheet, row, 2, value, { alignment: RTL });
      mergeColumns(sheet, row, 2, LAST);
      fitRow(row, value.length, WIDE_FACT_CHARS);
    };
    const pair = (row: number, first: Fact, second: Fact) => {
      label(row, 1, first.label);
      writeText(sheet, row, 2, first.value, { alignment: first.alignment });
      label(row, 3, second.label);
      writeText(sheet, row, 4, second.value, { alignment: second.alignment });
      mergeColumns(sheet, row, 4, LAST);
      fitRow(row, Math.max(first.value.length, second.value.length), PAIR_FACT_CHARS);
    };
    const certificate = `${String(header.certificateNumber)} (نسخة ${String(header.version)})`;
    pair(
      3,
      { label: 'رقم العقد', value: header.contractNumber, alignment: LTR },
      { label: 'المستخلص رقم', value: certificate, alignment: RTL },
    );
    wide(4, 'اسم العقد', header.contractTitle);
    pair(
      5,
      { label: 'أمر التكليف', value: header.workOrderNumber, alignment: LTR },
      { label: 'تاريخ الإصدار', value: header.issueDate, alignment: LTR },
    );
    wide(6, 'السنترال', header.central);
    wide(7, 'الكابينة', header.cabinets);
    wide(8, 'الموقع', header.sites);

    const head = 10;
    COLUMNS.forEach((text, i) =>
      writeText(sheet, head, i + 1, text, {
        font: BOLD,
        alignment: CENTER,
        border: BORDER,
        fill: HEAD_FILL,
      }),
    );
    rows.forEach((row, i) => {
      const values = [i + 1, row.name, row.unit, quantityValue(row.quantity), ''];
      values.forEach((value, column) => {
        const cell = sheet.getCell(head + 1 + i, column + 1);
        cell.value = value;
        cell.border = BORDER;
        cell.alignment = CENTER;
      });
    });
    writeSignatures(sheet, head + rows.length + 2, 2, LAST);

    sheet.pageSetup = {
      ...sheet.pageSetup,
      ...a4PageSetup('portrait'),
      printTitlesRow: `${String(head)}:${String(head)}`,
    };
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
