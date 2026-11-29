import ExcelJS from 'exceljs';

/**
 * TEST DATA ONLY: a synthetic client invoice template with the layout of the client's file
 * (ADR-063 part 5-A) — header cells with label and value in one cell, the civil and installation
 * sections with template item rows (lookups into a BOQ sheet, a shared line-total formula) and a
 * subtotal each, then the works total and the footer formulas. Placeholder texts only.
 */
export interface TemplateFixtureOptions {
  /** Adds the «قيمة 15% علاوة» row and the total with it (as in the client's file). */
  allowance?: boolean;
  /** Labels to leave out (their cells keep a neutral text). */
  without?: ('workOrder' | 'installationSection' | 'total')[];
  /** Template item rows per section (default 2). */
  itemRows?: number;
}

const thin: Partial<ExcelJS.Border> = { style: 'thin' };
const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
const itemFont: Partial<ExcelJS.Font> = { name: 'Arial', size: 14 };
const titleFont: Partial<ExcelJS.Font> = { name: 'Arial', size: 16, bold: true };

export const FIXTURE_SHEET = 'نموذج الفاتورة';

export async function invoiceTemplateFixture(
  options: TemplateFixtureOptions = {},
): Promise<Buffer> {
  const without = new Set(options.without ?? []);
  const itemRows = options.itemRows ?? 2;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(FIXTURE_SHEET, { views: [{ rightToLeft: true }] });
  sheet.columns = [7, 18, 60, 12, 16, 16, 20].map((width) => ({ width }));

  const merge = (range: string, text: string, font = titleFont) => {
    sheet.mergeCells(range);
    const cell = sheet.getCell(range.split(':')[0] ?? 'A1');
    cell.value = text;
    cell.font = font;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  };
  sheet.getRow(1).height = 40;
  merge('A2:G2', 'عنوان العقد (نص تجريبي)');
  merge('A3:C3', without.has('workOrder') ? 'بيان تجريبي' : 'أمر تكليف : 0');
  merge('D3:G3', 'فاتورة  رقم (  ) ');
  merge('A4:C4', 'موقع : ');
  merge('D4:G4', 'بتاريخ : ');
  merge('A5:C5', 'كابينة : ( نص تجريبي )');
  merge('D5:G5', 'سنترال : ');
  ['م', 'رقم البند', 'وصف الاعمال', 'الوحدة', 'العدد', 'سعر الوحدة', 'الاجمالي '].forEach(
    (text, index) => {
      const cell = sheet.getCell(6, index + 1);
      cell.value = text;
      cell.font = titleFont;
      cell.border = box;
    },
  );

  let row = 7;
  const section = (title: string, subtotalLabel: string, codes: string[]): number => {
    merge(`A${row}:G${row}`, title);
    sheet.getRow(row).height = 30;
    const first = row + 1;
    codes.forEach((code, index) => {
      const r = first + index;
      sheet.getRow(r).height = 45;
      const values: ExcelJS.CellValue[] = [
        index + 1,
        code,
        { formula: `IFERROR(VLOOKUP(B${r},'BOQ'!A:D,2,0),"")`, result: '' },
        { formula: `IFERROR(VLOOKUP(B${r},'BOQ'!A:D,3,0),"")`, result: '' },
        null,
        { formula: `IFERROR(VLOOKUP(B${r},'BOQ'!A:D,4,0),"")`, result: '' },
        index === 0
          ? ({
              formula: `IFERROR(F${r}*E${r},"")`,
              shareType: 'shared',
              ref: `G${first}:G${first + codes.length - 1}`,
              result: 0,
            } as unknown as ExcelJS.CellValue)
          : { sharedFormula: `G${first}`, result: 0 },
      ];
      values.forEach((value, column) => {
        const cell = sheet.getCell(r, column + 1);
        cell.value = value;
        cell.font = itemFont;
        cell.border = box;
        if (column >= 4) cell.numFmt = '#,##0.00';
      });
    });
    const subtotal = first + codes.length;
    merge(`A${subtotal}:F${subtotal}`, subtotalLabel);
    const cell = sheet.getCell(subtotal, 7);
    cell.value = { formula: `SUM(G${first}:G${subtotal - 1})`, result: 0 };
    cell.numFmt = '#,##0.000';
    cell.border = box;
    row = subtotal + 1;
    return subtotal;
  };
  const codes = (prefix: string) =>
    Array.from({ length: itemRows }, (_, i) => `${prefix}-${i + 1}`);
  const civilSubtotal = section(
    'أولآ : الأعمال المدنية ',
    'إجمالى  الأعمال المدنية غير شامل ضريبة القيمة المضافة',
    codes('T'),
  );
  const installationSubtotal = section(
    without.has('installationSection') ? 'قسم تجريبي' : 'ثانيآ : التركيبات  : ',
    'إجمالى  اعمال التركيبات غير شامل ضريبة القيمة المضافة',
    codes('U'),
  );
  const footer = (label: string, formula: string) => {
    // Without the total label no footer row holds «الاجمالي».
    merge(`A${row}:F${row}`, without.has('total') ? label.replace(/الاجـ+مالـ+ي/, 'مجموع') : label);
    const cell = sheet.getCell(row, 7);
    cell.value = { formula, result: 0 };
    cell.numFmt = '#,##0.000';
    cell.border = box;
    row += 1;
    return row - 1;
  };
  const works = footer(
    without.has('total') ? 'مجموع تجريبي' : 'الاجـــــمالـــــــي غير شامل ضريبة القيمة المضافة',
    `SUM(G${civilSubtotal}+G${installationSubtotal})`,
  );
  let beforeVat = works;
  if (options.allowance) {
    const allowance = footer('قيمة 15% علاوة', `G${works}*15/100`);
    beforeVat = footer('الاجـــــمالـــــــي شامل العلاوة', `G${allowance}+G${works}`);
  }
  const vat = footer('ضريبة القيمة المضافة 14% ', `G${beforeVat}*14%`);
  footer('الاجـــــمالـــــــي شامل ضريبة القيمة المضافة ', `G${vat}+G${beforeVat}`);
  sheet.pageSetup.printArea = `A1:G${row - 1}`;

  const boq = workbook.addWorksheet('BOQ', { state: 'hidden' });
  boq.addTable({
    name: 'BoqTable',
    ref: 'A1',
    headerRow: true,
    columns: [{ name: 'code' }, { name: 'description' }, { name: 'unit' }, { name: 'price' }],
    rows: [
      ['T-1', 'بند تجريبي', 'م', 1],
      ['U-1', 'بند تجريبي آخر', 'عدد', 2],
    ],
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
