import ExcelJS from 'exceljs';
import {
  certificateTotals,
  INVOICE_PLANNING_SECTION_TITLE,
  multiplyExact,
  type CertificateLine,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import type { InvoiceFill } from '../application/invoice-template.ports.js';
import { FIXTURE_SHEET, invoiceTemplateFixture } from '../testing/invoice-template-fixture.js';
import { readZipEntries } from '../../../common/xlsx/zip-entries.js';
import {
  mergeProblems,
  sharedFormulaProblems,
  wellFormedProblem,
  xlsxPackageProblems,
} from '../testing/xlsx-package-checks.js';
import { evaluateCell } from '../testing/evaluate-cell.js';
import { ExcelJsInvoiceWorkbook, PLANNING_SUBTOTAL_LABEL } from './exceljs-invoice-workbook.js';

const workbook = new ExcelJsInvoiceWorkbook();
let n = 0;
function line(
  code: string,
  workType: CertificateLine['workType'],
  quantity: string,
  unitPrice: string,
): CertificateLine {
  n += 1;
  return {
    workOrderItemId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    code,
    description: `وصف ${code}`,
    unit: 'م.ط',
    workType,
    quantity,
    addedBackCut: '0',
    unitPrice,
    lineTotal: multiplyExact(quantity, unitPrice),
    clientQuantity: null,
    clientCut: null,
  };
}

function fillOf(
  lines: CertificateLine[],
  vatPercent = '14',
  allowancePercent: string | null = null,
): InvoiceFill {
  return {
    invoiceNumber: '7',
    workOrderNumber: 'WO-9',
    issueDate: '29/11/2026',
    site: 'موقع 1، موقع 2',
    central: 'سنترال تجريبي - محافظة تجريبية',
    lines,
    totals: certificateTotals({ lines, allowancePercent, vatPercent }),
    allowancePercent,
    vatPercent,
  };
}

async function reload(file: Buffer): Promise<ExcelJS.Worksheet> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file as unknown as ArrayBuffer);
  const sheet = book.getWorksheet(FIXTURE_SHEET);
  if (!sheet) throw new Error('sheet missing');
  return sheet;
}

/** The cached result as read back (exceljs never writes a cached 0; Excel recalculates on open). */
const cached = (decimal: string) => (Number(decimal) === 0 ? undefined : Number(decimal));

const formulaAt = (sheet: ExcelJS.Worksheet, address: string) => {
  const value = sheet.getCell(address).value as { formula?: string; result?: unknown } | null;
  return { formula: value?.formula, result: value?.result };
};

describe('scan', () => {
  it('finds every label of the template and where', async () => {
    const scanned = await workbook.scan(await invoiceTemplateFixture());
    expect(scanned.missing).toEqual([]);
    expect(scanned.found).toEqual([
      { label: 'invoiceNumber', sheet: FIXTURE_SHEET, cell: 'D3' },
      { label: 'workOrder', sheet: FIXTURE_SHEET, cell: 'A3' },
      { label: 'site', sheet: FIXTURE_SHEET, cell: 'A4' },
      { label: 'date', sheet: FIXTURE_SHEET, cell: 'D4' },
      { label: 'central', sheet: FIXTURE_SHEET, cell: 'D5' },
      { label: 'civilSection', sheet: FIXTURE_SHEET, cell: 'A7' },
      { label: 'installationSection', sheet: FIXTURE_SHEET, cell: 'A11' },
      { label: 'total', sheet: FIXTURE_SHEET, cell: 'A15' },
    ]);
  });

  it('names the missing labels', async () => {
    const scanned = await workbook.scan(
      await invoiceTemplateFixture({ without: ['workOrder', 'installationSection'] }),
    );
    expect(scanned.missing).toEqual(['workOrder', 'installationSection', 'total']);
  });

  it('refuses a file that is not an .xlsx (422)', async () => {
    await expect(workbook.scan(Buffer.from('not a workbook'))).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE',
      httpStatus: 422,
    });
    await expect(
      workbook.scan(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)])),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE' });
  });
});

describe('fill', () => {
  it('writes the header, the lines under their sections and keeps the client formulas', async () => {
    const lines = [
      line('C-1', 'civil', '30.5', '12.5'),
      line('C-2', 'civil', '2', '3.123456'),
      line('C-3', 'civil', '1', '100'),
      line('I-1', 'installation', '4', '7'),
    ];
    const invoice = fillOf(lines);
    const { file, textCells } = await workbook.fill(await invoiceTemplateFixture(), invoice);
    expect(textCells).toEqual([]);
    expect(xlsxPackageProblems(file)).toEqual([]);
    const sheet = await reload(file);

    expect(sheet.getCell('A3').value).toBe('أمر تكليف : WO-9');
    expect(sheet.getCell('D3').value).toBe('فاتورة  رقم ( 7 )');
    expect(sheet.getCell('A4').value).toBe('موقع : موقع 1، موقع 2');
    expect(sheet.getCell('D4').value).toBe('بتاريخ : 29/11/2026');
    expect(sheet.getCell('D5').value).toBe('سنترال : سنترال تجريبي - محافظة تجريبية');
    expect(sheet.getCell('A3').font?.size).toBe(16); // style kept

    // Civil: 3 rows from 8 (the template had 2), numbered 1..3.
    expect([8, 9, 10].map((r) => sheet.getCell(`A${r}`).value)).toEqual([1, 2, 3]);
    expect([8, 9, 10].map((r) => sheet.getCell(`B${r}`).value)).toEqual(['C-1', 'C-2', 'C-3']);
    expect(sheet.getCell('C9').value).toBe('وصف C-2');
    expect(sheet.getCell('D9').value).toBe('م.ط');
    expect(sheet.getCell('E8').value).toBe(30.5);
    expect(sheet.getCell('F9').value).toBe(3.123456);
    expect(formulaAt(sheet, 'G9')).toEqual({ formula: 'E9*F9', result: 6.246912 });
    expect(sheet.getCell('E10').numFmt).toBe('#,##0.00'); // style of the first item row
    expect(sheet.getCell('G10').border?.top?.style).toBe('thin');
    expect(formulaAt(sheet, 'G11')).toEqual({ formula: 'SUM(G8:G10)', result: 487.496912 });
    // Installation: 1 row (the template had 2).
    expect(sheet.getCell('A12').value).toBe('ثانيآ : التركيبات  : ');
    expect(sheet.getCell('A13').value).toBe(1);
    expect(formulaAt(sheet, 'G14')).toEqual({ formula: 'SUM(G13:G13)', result: 28 });
    // Works total, VAT and grand total: the client's formulas, cached from the frozen totals.
    expect(formulaAt(sheet, 'G15')).toEqual({
      formula: 'SUM(G11+G14)',
      result: Number(invoice.totals.worksTotal),
    });
    expect(formulaAt(sheet, 'G16')).toEqual({
      formula: 'G15*14%',
      result: Number(invoice.totals.vat),
    });
    expect(formulaAt(sheet, 'G17')).toEqual({
      formula: 'G16+G15',
      result: Number(invoice.totals.grandTotal),
    });
    expect(sheet.model.merges).toEqual(
      expect.arrayContaining(['A7:G7', 'A11:F11', 'A12:G12', 'A14:F14', 'A15:F15', 'A17:F17']),
    );
    expect(sheet.model.merges).not.toContain('A10:F10');
    expect(sheet.pageSetup.printArea).toMatch(/A1:\$?G17$/);
    const workbookXml = readZipEntries(file).get('xl/workbook.xml')?.toString('utf8');
    expect(workbookXml).toMatch(/<calcPr[^>]*fullCalcOnLoad="1"/);
    // No planning section without planning lines.
    sheet.eachRow((row) =>
      row.eachCell((cell) => expect(cell.value).not.toBe(INVOICE_PLANNING_SECTION_TITLE)),
    );
  });

  it('adds the planning section with its subtotal in the works total', async () => {
    const lines = [
      line('C-1', 'civil', '1', '10'),
      line('I-1', 'installation', '2', '5'),
      line('P-1', 'planning', '4', '50'),
      line('P-2', 'planning', '1.5', '2'),
    ];
    const invoice = fillOf(lines);
    const { file } = await workbook.fill(
      await invoiceTemplateFixture({ allowance: true }),
      invoice,
    );
    expect(xlsxPackageProblems(file)).toEqual([]);
    const sheet = await reload(file);
    // civil 8 (+subtotal 9), installation title 10, item 11, subtotal 12, planning 13-16.
    expect(sheet.getCell('A13').value).toBe(INVOICE_PLANNING_SECTION_TITLE);
    expect(sheet.getCell('A13').font?.bold).toBe(true);
    expect([14, 15].map((r) => sheet.getCell(`B${r}`).value)).toEqual(['P-1', 'P-2']);
    expect([14, 15].map((r) => sheet.getCell(`A${r}`).value)).toEqual([1, 2]);
    expect(sheet.getCell('A16').value).toBe(PLANNING_SUBTOTAL_LABEL);
    expect(formulaAt(sheet, 'G16')).toEqual({ formula: 'SUM(G14:G15)', result: 203 });
    expect(formulaAt(sheet, 'G17')).toEqual({ formula: 'SUM(G9+(G12+G16))', result: 223 });
    expect(Number(invoice.totals.worksTotal)).toBe(223);
    expect(sheet.model.merges).toEqual(expect.arrayContaining(['A13:G13', 'A16:F16', 'A17:F17']));
    // No allowance on the work order: the client's علاوة row stays, at 0 %.
    expect(formulaAt(sheet, 'G18')).toEqual({ formula: 'G17*0/100', result: cached('0') });
    expect(sheet.getCell('A18').value).toBe('قيمة 0% علاوة');
    expect(formulaAt(sheet, 'G19')).toEqual({ formula: 'G18+G17', result: 223 });
    expect(formulaAt(sheet, 'G20')).toEqual({
      formula: 'G19*14%',
      result: Number(invoice.totals.vat),
    });
    expect(formulaAt(sheet, 'G21').result).toBe(Number(invoice.totals.grandTotal));
  });

  describe('the work order علاوة % and the contract VAT % in the client formulas', () => {
    const lines = () => [
      line('C-1', 'civil', '30.5', '12.5'),
      line('C-2', 'civil', '2', '3.123456'),
      line('I-1', 'installation', '4', '7'),
      line('I-2', 'installation', '1.25', '19.99'),
    ];
    // Rows: civil 8-9 + subtotal 10, installation 12-13 + subtotal 14, works 15, علاوة 16,
    // works + علاوة 17, VAT 18, grand total 19.
    it.each([
      { allowance: '15', vat: '14' },
      { allowance: '12.5', vat: '10' },
      { allowance: null, vat: '14' },
      { allowance: '0', vat: '14' },
    ])(
      'allowance $allowance, VAT $vat: the file total is the frozen grand total',
      async ({ allowance, vat }) => {
        const invoice = fillOf(lines(), vat, allowance);
        const { file } = await workbook.fill(
          await invoiceTemplateFixture({ allowance: true }),
          invoice,
        );
        expect(xlsxPackageProblems(file)).toEqual([]);
        const sheet = await reload(file);
        const { totals } = invoice;
        expect(formulaAt(sheet, 'G16')).toEqual({
          formula: `G15*${allowance ?? '0'}/100`,
          result: cached(totals.allowance ?? '0'),
        });
        expect(sheet.getCell('A16').value).toBe(`قيمة ${allowance ?? '0'}% علاوة`);
        expect(formulaAt(sheet, 'G17')).toEqual({
          formula: 'G16+G15',
          result: Number(totals.totalBeforeVat),
        });
        expect(formulaAt(sheet, 'G18')).toEqual({
          formula: `G17*${vat}%`,
          result: Number(totals.vat),
        });
        expect(sheet.getCell('A18').value).toBe(`ضريبة القيمة المضافة ${vat}% `);
        expect(formulaAt(sheet, 'G19')).toEqual({
          formula: 'G18+G17',
          result: Number(totals.grandTotal),
        });
        // Recomputed from the written cells (no cached result used), exactly.
        expect(evaluateCell(sheet, 'G15')).toBe(totals.worksTotal);
        expect(evaluateCell(sheet, 'G16')).toBe(totals.allowance ?? '0');
        expect(evaluateCell(sheet, 'G18')).toBe(totals.vat);
        expect(evaluateCell(sheet, 'G19')).toBe(totals.grandTotal);
      },
    );

    it('a template without an allowance row: VAT only, refused when the version has a %', async () => {
      const without = await invoiceTemplateFixture();
      const plain = fillOf(lines(), '12');
      const sheet = await reload((await workbook.fill(without, plain)).file);
      expect(formulaAt(sheet, 'G16')).toEqual({
        formula: 'G15*12%',
        result: Number(plain.totals.vat),
      });
      expect(evaluateCell(sheet, 'G17')).toBe(plain.totals.grandTotal);
      await expect(workbook.fill(without, fillOf(lines(), '14', '15'))).rejects.toMatchObject({
        code: 'CONFLICT',
        httpStatus: 409,
        details: { reason: 'TEMPLATE_LABELS_MISSING', missing: ['allowance'] },
      });
    });

    it('refuses a VAT row whose formula holds no rate it can rewrite', async () => {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load((await invoiceTemplateFixture()) as unknown as ArrayBuffer);
      const sheet = book.getWorksheet(FIXTURE_SHEET);
      if (!sheet) throw new Error('sheet missing');
      sheet.getCell('G16').value = { formula: 'G15*H16', result: 0 };
      const template = Buffer.from(await book.xlsx.writeBuffer());
      await expect(workbook.fill(template, fillOf(lines()))).rejects.toMatchObject({
        details: { reason: 'TEMPLATE_LABELS_MISSING', missing: ['vat'] },
      });
    });
  });

  it('writes 4-decimal quantities × 6-decimal prices exactly', async () => {
    const lines = [
      line('C-1', 'civil', '1234.5678', '9876.543219'),
      line('C-2', 'civil', '123456789012.3456', '1.5'),
      line('I-1', 'installation', '0.0001', '0.000001'),
    ];
    const { file, textCells } = await workbook.fill(await invoiceTemplateFixture(), fillOf(lines));
    const sheet = await reload(file);
    expect(sheet.getCell('E8').value).toBe(1234.5678);
    expect(sheet.getCell('F8').value).toBe(9876.543219);
    // 15 significant digits are kept; 16 are not: the exact text is written instead.
    expect(sheet.getCell('E9').value).toBe('123456789012.3456');
    expect(textCells).toEqual([`${FIXTURE_SHEET}!E9`]);
    expect(lines[0]?.lineTotal).toBe('12193262.2334857482');
    expect(formulaAt(sheet, 'G8')).toEqual({
      formula: 'E8*F8',
      result: Number('12193262.2334857482'),
    });
    expect(sheet.getCell('E12').value).toBe(0.0001);
    expect(formulaAt(sheet, 'G12').result).toBe(1e-10);
  });

  it('a section without lines keeps one empty row so the client range stays valid', async () => {
    const { file } = await workbook.fill(
      await invoiceTemplateFixture({ itemRows: 1 }),
      fillOf([line('C-1', 'civil', '2', '3')]),
    );
    expect(xlsxPackageProblems(file)).toEqual([]);
    const sheet = await reload(file);
    expect(sheet.getCell('A10').value).toBe('ثانيآ : التركيبات  : ');
    expect(sheet.getCell('A11').value).toBeNull();
    expect(sheet.getCell('G11').value).toBeNull();
    expect(formulaAt(sheet, 'G12').formula).toBe('SUM(G11:G11)');
    expect(formulaAt(sheet, 'G13')).toEqual({ formula: 'SUM(G9+G12)', result: 6 });
  });

  it('keeps the BOQ table header and drops nothing else of the package', async () => {
    const { file } = await workbook.fill(
      await invoiceTemplateFixture(),
      fillOf([line('C-1', 'civil', '1', '1')]),
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file as unknown as ArrayBuffer);
    const table = (
      book.getWorksheet('BOQ') as unknown as {
        tables: Record<string, { model: { headerRow: boolean } }>;
      }
    ).tables.BoqTable;
    expect(table?.model.headerRow).toBe(true);
    expect(book.getWorksheet('BOQ')?.getCell('A1').value).toBe('code');
  });

  it('follows references from other sheets and many inserted rows', async () => {
    const template = await invoiceTemplateFixture();
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(template as unknown as ArrayBuffer);
    book.addWorksheet('Summary').getCell('A1').value = {
      formula: `'${FIXTURE_SHEET}'!G15*2`,
      result: 0,
    };
    const withSummary = Buffer.from(await book.xlsx.writeBuffer());
    const lines = Array.from({ length: 25 }, (_, i) => line(`C-${i + 1}`, 'civil', '1', '2'));
    const { file } = await workbook.fill(withSummary, fillOf(lines));
    expect(xlsxPackageProblems(file)).toEqual([]);
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(file as unknown as ArrayBuffer);
    const sheet = reloaded.getWorksheet(FIXTURE_SHEET);
    expect(sheet?.getCell('A32').value).toBe(25);
    expect((sheet?.getCell('G33').value as { formula: string }).formula).toBe('SUM(G8:G32)');
    expect(
      (reloaded.getWorksheet('Summary')?.getCell('A1').value as { formula: string }).formula,
    ).toBe(`'${FIXTURE_SHEET}'!G37*2`);
  });
});

describe('xlsx package checks', () => {
  it('sees broken XML, broken shared formulas and overlapping merges', () => {
    expect(wellFormedProblem('<a><b/></a>')).toBeNull();
    expect(
      wellFormedProblem('<?xml version="1.0"?><a x="1"><!-- c --><![CDATA[<]]></a>'),
    ).toBeNull();
    expect(wellFormedProblem('<a><b></a>')).toMatch(/mismatched/);
    expect(wellFormedProblem('<a>')).toMatch(/unclosed/);
    expect(wellFormedProblem('<a>1 < 2</a>')).toMatch(/stray/);
    expect(wellFormedProblem('<a>&nbsp;</a>')).toMatch(/entity/);
    expect(wellFormedProblem('<a x="1" x="2"/>')).toMatch(/duplicate attribute/);
    expect(wellFormedProblem('<a/><b/>')).toMatch(/2 root/);
    const master = '<c r="G10"><f t="shared" ref="G10:G12" si="0">A10</f></c>';
    expect(sharedFormulaProblems(`${master}<c r="G11"><f t="shared" si="0"/></c>`)).toEqual([]);
    expect(sharedFormulaProblems(`${master}<c r="G13"><f t="shared" si="0"/></c>`)).toEqual([
      "shared formula 0 at G13 is outside its master's range",
    ]);
    expect(sharedFormulaProblems('<c r="G2"><f t="shared" si="4"/></c>')).toEqual([
      'shared formula 4 at G2 has no master',
    ]);
    expect(sharedFormulaProblems('<c r="G2"><f t="shared">A1</f></c>')).toHaveLength(1);
    expect(sharedFormulaProblems(`${master}${master}`)).toContain(
      'two masters for shared formula 0',
    );
    expect(mergeProblems('<mergeCell ref="A1:C1"/><mergeCell ref="B1:B3"/>')).toHaveLength(1);
  });
});
