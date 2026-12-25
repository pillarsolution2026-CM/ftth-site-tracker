import { multiplyExact } from '@ftth/shared';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { FrozenContractorVersion } from '../application/contractor-certificate.ports.js';
import type { ContractorDetailRow } from '../domain/contractor-certificate.js';
import { ExcelJsContractorCertificate } from './exceljs-contractor-certificate.js';

const row = (over: Partial<ContractorDetailRow>): ContractorDetailRow => {
  const base: ContractorDetailRow = {
    workOrderItemId: 'c1',
    code: '1-01',
    description: 'حفر',
    scope: null,
    unit: 'م',
    workType: 'civil',
    quantity: '2',
    unitPrice: '10.5',
    lineTotal: '',
    place: 'cabinet',
    siteId: 'A',
    siteName: 'موقع أ',
    cabinetName: '1-4',
    supervisorId: 's1',
    supervisorName: 'أحمد',
    ...over,
  };
  return { ...base, lineTotal: multiplyExact(base.quantity, base.unitPrice) };
};

/** Civil 2 × 10.5 and 1.2345 × 3.123456, planning 1 × 0. */
function frozen(over: Partial<FrozenContractorVersion> = {}): FrozenContractorVersion {
  const detail = [
    row({}),
    row({
      workOrderItemId: 'c2',
      code: '00123',
      description: '=HYPERLINK("http://x")',
      quantity: '1.2345',
      unitPrice: '3.123456',
      place: 'main',
      cabinetName: null,
      supervisorName: '@cmd',
    }),
    row({
      workOrderItemId: 'p',
      code: 'P',
      workType: 'planning',
      quantity: '1',
      unitPrice: '0',
      place: 'planning',
      cabinetName: null,
    }),
  ];
  return {
    version: 2,
    number: 7,
    scope: { siteIds: ['A'], cabinets: [], mainElementFeatureIds: [] },
    issueDate: '2026-11-09',
    reason: 'x',
    currency: 'EGP',
    header: {
      contractNumber: 'C-9',
      contractName: 'عقد تجريبي',
      contractorName: '=1+1',
      workOrderNumber: 'WO-1',
      central: 'سنترال تجريبي',
      governorate: 'محافظة تجريبية',
      siteNames: ['موقع أ'],
      cabinetNames: ['1-4', '1-5'],
      supervisorNames: ['أحمد', 'على'],
    },
    lines: detail.map(
      ({
        workOrderItemId,
        code,
        description,
        scope,
        unit,
        workType,
        quantity,
        unitPrice,
        lineTotal,
      }) => ({
        workOrderItemId,
        code,
        description,
        scope,
        unit,
        workType,
        quantity,
        unitPrice,
        lineTotal,
      }),
    ),
    detail,
    total: '24.855906432',
    ...over,
  };
}

async function open(version = frozen()) {
  const file = await new ExcelJsContractorCertificate().write(version);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file as unknown as ArrayBuffer);
  return { book, zip: await JSZip.loadAsync(file) };
}

function sheetOf(book: ExcelJS.Workbook, index: number): ExcelJS.Worksheet {
  const sheet = book.worksheets[index];
  if (!sheet) throw new Error(`no sheet ${index}`);
  return sheet;
}

async function part(zip: JSZip, name: string): Promise<string> {
  const file = zip.file(name);
  if (!file) throw new Error(`no part ${name}`);
  return file.async('string');
}

const plain = (text: string) => text.replace(/[‎‏]/g, '');
/** Every row as its distinct cell values (merged areas once), without the direction marks. */
function texts(sheet: ExcelJS.Worksheet | undefined): string[][] {
  const result: string[][] = [];
  sheet?.eachRow((r) => {
    const values: string[] = [];
    r.eachCell((cell) => {
      if (cell.isMerged && cell.master !== cell) return;
      const formula = cell.formula ? `=${cell.formula}` : null;
      values.push(formula ?? plain(String(cell.value ?? '')));
    });
    result.push(values.filter((v) => v !== ''));
  });
  return result;
}

describe('ExcelJsContractorCertificate', () => {
  it('writes the certificate sheet', async () => {
    const { book } = await open();
    expect(book.worksheets.map((s) => s.name)).toEqual(['مستخلص المقاول', 'تفصيل حسب الكابينة']);
    expect(texts(book.worksheets[0])).toEqual([
      ['مستخلص مقاول'],
      ['العقد : عقد رقم (C-9) – (عقد تجريبي)', 'مستخلص مقاول رقم ( 7 )'],
      ['المقاول : =1+1', 'بتاريخ : 09/11/2026'],
      ['أمر تكليف : WO-1', 'سنترال : سنترال تجريبي – محافظة محافظة تجريبية'],
      ['موقع : موقع أ', 'الكابينات : 1-4 ، 1-5'],
      ['المشرفين : أحمد ، على'],
      ['م', 'رقم البند', 'وصف الأعمال', 'الوحدة', 'الكمية', 'سعر المقاول', 'الإجمالي'],
      ['أولاً : الأعمال المدنية'],
      ['1', '1-01', 'حفر', 'م', '2', '10.5', '=E9*F9'],
      ['2', '00123', '=HYPERLINK("http://x")', 'م', '1.2345', '3.123456', '=E10*F10'],
      ['إجمالي الأعمال المدنية', '=SUM(G9:G10)'],
      // No installations: the ordinals follow what is shown, the rows restart.
      ['ثانياً : أعمال التخطيط'],
      ['1', 'P', 'حفر', 'م', '1', '0', '=E13*F13'],
      ['إجمالي أعمال التخطيط', '=SUM(G13:G13)'],
      ['إجمالي قيمة الأعمال (بدون أي خصومات)', '=G11+G14'],
      ['عن المقاول', 'عن الشركة'],
      ['الاسم / التوقيع : ....................', 'الاسم / التوقيع : ....................'],
    ]);
  });

  it('writes the detail sheet by place, with the supervisor', async () => {
    const { book } = await open();
    const rows = texts(book.worksheets[1]);
    expect(rows[0]).toEqual(['مستخلص مقاول – تفصيل حسب الكابينة']);
    expect(rows.slice(6)).toEqual([
      ['م', 'رقم البند', 'وصف الأعمال', 'المشرف', 'الوحدة', 'الكمية', 'سعر المقاول', 'الإجمالي'],
      ['كابينة 1-4'],
      ['1', '1-01', 'حفر', 'أحمد', 'م', '2', '10.5', '=F9*G9'],
      ['إجمالي كابينة 1-4', '=SUM(H9:H9)'],
      ['رئيسي'],
      ['1', '00123', '=HYPERLINK("http://x")', '@cmd', 'م', '1.2345', '3.123456', '=F12*G12'],
      ['إجمالي رئيسي', '=SUM(H12:H12)'],
      ['التخطيط'],
      ['1', 'P', 'حفر', 'أحمد', 'م', '1', '0', '=F15*G15'],
      ['إجمالي التخطيط', '=SUM(H15:H15)'],
      ['الإجمالي (نفس إجمالي المستخلص)', '=H10+H13+H16'],
    ]);
  });

  it('names the scope of a row in its description, on both sheets (ADR-093)', async () => {
    // User test 2026-12-23, item 15: a splice row showed only «تركيب بوكسيات …».
    const splice = row({
      workOrderItemId: 'i1',
      code: '2-12-4-2',
      description: 'تركيب بوكسيات توزيع سعة 4 فرعة',
      scope: 'لحام البوكس',
      workType: 'installation',
      quantity: '2',
      unitPrice: '120',
    });
    const { book } = await open(frozen({ lines: [splice], detail: [splice], total: '240' }));
    const described = 'تركيب بوكسيات توزيع سعة 4 فرعة — نطاق العمل: لحام البوكس';
    expect(texts(book.worksheets[0])).toContainEqual([
      '1',
      '2-12-4-2',
      described,
      'م',
      '2',
      '120',
      '=E9*F9',
    ]);
    expect(texts(book.worksheets[1]).some((cells) => cells.includes(described))).toBe(true);
  });

  it('caches the frozen figures and hides no decimal', async () => {
    const { book } = await open();
    const sheet = sheetOf(book, 0);
    expect(sheet.getCell('G10').result).toBe(3.855906432);
    expect(sheet.getCell('G10').numFmt).toBe('#,##0.00');
    expect(sheet.getCell('G13').result).toBe(0);
    expect(sheet.getCell('G15').result).toBe(24.855906432);
    expect(sheet.getCell('G15').numFmt).toBe('#,##0.000');
    expect(sheetOf(book, 1).getCell('H17').result).toBe(24.855906432);
    expect(sheet.getCell('E10').numFmt).toBe('#,##0.0000');
    expect(sheet.getCell('F10').numFmt).toBe('#,##0.000000');
    expect(sheet.getCell('E9').numFmt).toBe('#,##0');
  });

  it('writes a number Excel cannot hold as its exact text', async () => {
    const big = row({ quantity: '12345678901234.5678', unitPrice: '1.5' });
    const { book } = await open(frozen({ lines: [big], detail: [big], total: big.lineTotal }));
    expect(sheetOf(book, 0).getCell('E9').value).toBe('12345678901234.5678');
  });

  it('keeps texts as strings: no formula comes from the data', async () => {
    const { book, zip } = await open();
    const sheet = sheetOf(book, 0);
    expect(sheet.getCell('C10').type).toBe(ExcelJS.ValueType.String);
    expect(sheet.getCell('B10').value).toBe('00123');
    expect(sheet.getCell('B10').numFmt).toBe('@');
    const xml = await part(zip, 'xl/worksheets/sheet1.xml');
    expect(xml).not.toContain('HYPERLINK');
    expect([...xml.matchAll(/<f>([^<]*)<\/f>/g)].map((m) => m[1])).toEqual([
      'E9*F9',
      'E10*F10',
      'SUM(G9:G10)',
      'E13*F13',
      'SUM(G13:G13)',
      'G11+G14',
    ]);
    // A zero result is cached too.
    expect(xml).toContain('<f>E13*F13</f><v>0</v>');
  });

  it('is A4, right to left, one page wide, with the column heads on every page', async () => {
    const { book, zip } = await open();
    for (const sheet of book.worksheets) {
      expect(sheet.views[0]?.rightToLeft).toBe(true);
      expect(sheet.pageSetup).toMatchObject({ paperSize: 9, fitToPage: true, fitToWidth: 1 });
    }
    expect(sheetOf(book, 0).columns.map((c) => c.width)).toEqual([5, 11, 58, 8, 12, 12, 15]);
    expect(sheetOf(book, 1).columns.map((c) => c.width)).toEqual([5, 11, 50, 18, 8, 12, 12, 15]);
    const workbook = await part(zip, 'xl/workbook.xml');
    expect(workbook).toContain('&apos;مستخلص المقاول&apos;!$7:$7');
    expect(workbook).toContain('&apos;تفصيل حسب الكابينة&apos;!$7:$7');
  });

  it('names the site on every block when there are several; blanks what is not known', async () => {
    const one = row({});
    const two = row({ siteId: 'B', siteName: 'موقع ب', quantity: '1' });
    const version = frozen({
      lines: [{ ...row({ quantity: '3' }) }],
      detail: [one, two],
      total: '31.5',
      header: {
        ...frozen().header,
        contractName: null,
        central: null,
        governorate: null,
        siteNames: ['موقع أ', 'موقع ب'],
        cabinetNames: [],
      },
    });
    const { book } = await open(version);
    const main = texts(book.worksheets[0]).flat();
    expect(main).toContain('العقد : عقد رقم (C-9)');
    expect(main).toContain('سنترال : ........ – محافظة ........');
    expect(main).toContain('الكابينات : —');
    const detail = texts(book.worksheets[1]).flat();
    expect(detail).toContain('كابينة 1-4 – موقع أ');
    expect(detail).toContain('إجمالي كابينة 1-4 – موقع ب');
  });

  it('breaks long lists between names and makes the rows high enough', async () => {
    const cabinetNames = Array.from({ length: 40 }, (_, i) => `1-${i + 1}`);
    const { book } = await open(frozen({ header: { ...frozen().header, cabinetNames } }));
    const cell = sheetOf(book, 0).getCell('D5');
    const lines = plain(String(cell.value)).split('\n');
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.join(' ')).toBe(`الكابينات : ${cabinetNames.join(' ، ')}`);
    expect(sheetOf(book, 0).getRow(5).height).toBeGreaterThanOrEqual(lines.length * 22);
    expect(sheetOf(book, 0).getRow(9).height).toBe(22);
  });

  it('refuses a book whose detail does not add up', async () => {
    const version = frozen();
    await expect(
      new ExcelJsContractorCertificate().write({ ...version, detail: version.detail.slice(1) }),
    ).rejects.toThrow(/detail/);
    await expect(
      new ExcelJsContractorCertificate().write({ ...version, total: '24.86' }),
    ).rejects.toThrow(/total/);
  });
});
