import { describe, expect, it } from 'vitest';
import {
  findInvoiceLabels,
  footerRateCells,
  labelEnd,
  type TemplateSheetText,
} from './invoice-template.js';

const sheet = (name: string, rows: [number, number, string][]): TemplateSheetText => ({
  name,
  cells: rows.map(([row, column, text]) => ({ row, column, text })),
});

const invoice = sheet('Inv', [
  [3, 1, 'أمر تكليف : 13'],
  [3, 4, 'فاتورة  رقم ( 55 ) '],
  [4, 1, 'موقع : نص'],
  [4, 4, 'بتاريخ : '],
  [5, 4, 'سنترال : نص'],
  [6, 7, 'الاجمالي '],
  [7, 1, 'أولآ : الأعمال المدنية '],
  [18, 1, 'إجمالى  الأعمال المدنية غير شامل'],
  [19, 1, 'ثانيآ : التركيبات  : '],
  [29, 1, 'إجمالى  اعمال التركيبات'],
  [30, 1, 'الاجـــــمالـــــــي غير شامل ضريبة القيمة المضافة'],
  [32, 1, 'الاجمالي شامل'],
]);

describe('findInvoiceLabels', () => {
  it('finds every label, the works total after the installations title', () => {
    const { places, missing } = findInvoiceLabels([invoice]);
    expect(missing).toEqual([]);
    expect(places.total).toMatchObject({ sheet: 'Inv', cell: 'A30', row: 30 });
    expect(places.civilSection?.cell).toBe('A7');
    expect(places.installationSection?.cell).toBe('A19');
    expect(places.invoiceNumber?.cell).toBe('D3');
    expect(places.workOrder?.text).toBe('أمر تكليف : 13');
  });

  it('reports what is missing, in the contract order', () => {
    const noInstallation = sheet(
      'Inv',
      invoice.cells
        .filter((c) => c.row !== 19 && c.row !== 3)
        .map((c) => [c.row, c.column, c.text] as [number, number, string]),
    );
    expect(findInvoiceLabels([noInstallation]).missing).toEqual([
      'invoiceNumber',
      'workOrder',
      'installationSection',
      'total',
    ]);
    expect(findInvoiceLabels([]).missing).toHaveLength(8);
  });

  it('reads the sections on the civil sheet only, header labels there first', () => {
    const other = sheet('A-first', [
      [1, 1, 'موقع : آخر'],
      [50, 1, 'ثانياً: التركيبات'],
    ]);
    const { places } = findInvoiceLabels([
      other,
      sheet('Inv', [
        [4, 1, 'موقع : هنا'],
        [7, 1, 'أولاً: الأعمال المدنية'],
      ]),
    ]);
    expect(places.site).toMatchObject({ sheet: 'Inv', cell: 'A4' });
    expect(places.installationSection).toBeUndefined();
    expect(findInvoiceLabels([other]).places.site?.sheet).toBe('A-first');
  });

  it('installations before civil works do not count', () => {
    const { missing } = findInvoiceLabels([
      sheet('Inv', [
        [2, 1, 'ثانياً: التركيبات'],
        [5, 1, 'أولاً: الأعمال المدنية'],
      ]),
    ]);
    expect(missing).toContain('installationSection');
  });
});

describe('labelEnd', () => {
  it('ends right after the label, however it is spaced', () => {
    expect(labelEnd('أمر تكليف : 13', 'workOrder')).toBe(9);
    expect(labelEnd('فاتورة  رقم ( 55 )', 'invoiceNumber')).toBe(11);
    expect(labelEnd('بلا', 'date')).toBe(3);
  });
});

describe('footerRateCells', () => {
  it('finds the علاوة and VAT rows after the works total only, in order', () => {
    const footer = sheet('Inv', [
      [18, 1, 'إجمالى  الأعمال المدنية غير شامل ضريبة القيمة المضافة'],
      [30, 1, 'الاجـــــمالـــــــي غير شامل ضريبة القيمة المضافة'],
      [31, 1, 'قيمة 15% علاوة'],
      [32, 1, 'الاجـــــمالـــــــي شامل العلاوة'],
      [33, 1, 'ضريبة القيمه المضافه 14% '],
      [34, 1, 'الاجمالي شامل ضريبة القيمة المضافة'],
    ]);
    const cells = footerRateCells(footer, 30);
    expect(cells.allowance.map((c) => c.row)).toEqual([31, 32]);
    expect(cells.vat.map((c) => c.row)).toEqual([33, 34]);
    expect(footerRateCells(sheet('Inv', [[31, 1, 'القيمة المضافة']]), 30).vat).toHaveLength(1);
    expect(footerRateCells(footer, 34)).toEqual({ allowance: [], vat: [] });
  });
});
