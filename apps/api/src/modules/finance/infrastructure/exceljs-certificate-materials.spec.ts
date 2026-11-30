import type { CertificateMaterialRow } from '@ftth/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import type { MaterialsSheetHeader } from '../application/certificate-materials.ports.js';
import { xlsxPackageProblems } from '../testing/xlsx-package-checks.js';
import { ExcelJsCertificateMaterials } from './exceljs-certificate-materials.js';

const header: MaterialsSheetHeader = {
  contractNumber: 'C-12/3',
  contractTitle: 'Contract title',
  workOrderNumber: 'WO-7',
  certificateNumber: 4,
  version: 2,
  central: 'Central',
  cabinets: 'أعمال ثانوي : 1-4، 1-5',
  sites: 'Site 1، Site 2',
  issueDate: '2026-11-29',
};
const row = (name: string, quantity: string): CertificateMaterialRow => ({
  name,
  unit: 'متر',
  kind: 'bundle',
  quantity,
});

async function sheetOf(rows: CertificateMaterialRow[], over: Partial<MaterialsSheetHeader> = {}) {
  const file = await new ExcelJsCertificateMaterials().write(rows, { ...header, ...over });
  expect(xlsxPackageProblems(file)).toEqual([]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file as unknown as ArrayBuffer);
  expect(workbook.worksheets).toHaveLength(1);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('no sheet');
  return sheet;
}
const values = (sheet: ExcelJS.Worksheet, rowNo: number) =>
  [1, 2, 3, 4, 5].map((col) => sheet.getCell(rowNo, col).value);

describe('ExcelJsCertificateMaterials (ADR-065 part 7-C)', () => {
  it('is one right-to-left A4 portrait sheet whose table head repeats', async () => {
    const sheet = await sheetOf([row('a', '1')]);
    expect(sheet.views[0]?.rightToLeft).toBe(true);
    expect(sheet.pageSetup).toMatchObject({
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '10:10',
    });
  });

  it('prints the header, the rows and the two signatures', async () => {
    const sheet = await sheetOf([row('a', '1.2500'), row('b', '12')]);
    expect(sheet.getCell('A1').value).toBe('كشف المهمات المستخدمة بالمستخلص');
    expect(
      ['B3', 'D3', 'B4', 'B5', 'D5', 'B6', 'B7', 'B8'].map((a) => sheet.getCell(a).value),
    ).toEqual([
      'C-12/3',
      '4 (نسخة 2)',
      'Contract title',
      'WO-7',
      '2026-11-29',
      'Central',
      'أعمال ثانوي : 1-4، 1-5',
      'Site 1، Site 2',
    ]);
    for (const address of ['B3', 'B5', 'D5']) {
      expect(sheet.getCell(address).alignment.readingOrder).toBe('ltr');
    }
    expect(values(sheet, 10)).toEqual(['م', 'الصنف', 'الوحدة', 'الكمية', 'ملاحظات']);
    expect(values(sheet, 11).slice(0, 4)).toEqual([1, 'a', 'متر', 1.25]);
    expect(values(sheet, 12).slice(0, 4)).toEqual([2, 'b', 'متر', 12]);
    expect([null, '']).toContain(sheet.getCell('E11').value);
    expect(sheet.getCell('A14').value).toBe('عن الشركة المنفذة');
    expect(sheet.getCell('C14').value).toBe('عن العميل');
    expect(sheet.getCell('A15').value).toContain('التوقيع');
  });

  it('keeps every digit: a quantity Excel would round is written as text', async () => {
    const sheet = await sheetOf([row('a', '12345678901234.5678'), row('b', '0.1')]);
    expect(sheet.getCell('D11').value).toBe('12345678901234.5678');
    expect(sheet.getCell('D12').value).toBe(0.1);
  });

  it('writes names as text, never as formulas, and fits long facts', async () => {
    const formula = '=HYPERLINK("http://x","y")';
    const sheet = await sheetOf([row(formula, '1'), row('+1', '1')], {
      contractTitle: '=1+1',
      sites: 'x'.repeat(160),
    });
    for (const [address, text] of [
      ['B11', formula],
      ['B12', '+1'],
      ['B4', '=1+1'],
    ] as const) {
      expect(sheet.getCell(address).type).toBe(ExcelJS.ValueType.String);
      expect(sheet.getCell(address).value).toBe(text);
    }
    expect(sheet.getRow(8).height).toBeGreaterThan(sheet.getRow(7).height);
  });
});
