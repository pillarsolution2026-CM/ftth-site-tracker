import {
  CROSS_CONNECTION_FIELDS,
  CROSS_CONNECTION_REASONS,
  type CrossConnectionMissing,
} from '@ftth/shared';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { xlsxPackageProblems } from '../../finance/testing/xlsx-package-checks.js';
import type { BoxRow, CrossConnectionSheet } from '../domain/cross-connection.js';
import {
  ExcelJsCrossConnection,
  FIELD_LABELS,
  MISSING_SHEET_NAME,
  NO_MISSING_TEXT,
  REASON_LABELS,
  SHEET_NAME,
  titleOf,
} from './exceljs-cross-connection.js';

const emptyBox = (name: string, number: number | null): BoxRow => ({
  featureId: name,
  name,
  number,
  numberText: number === null ? null : String(number),
  passiveOdfPort: null,
  odf1Cassette: null,
  odf1Port: null,
  lgxNo: null,
  lgxCapacity: null,
  lgxPort: null,
  odf2Cassette: null,
  odf2Port: null,
  odf2Connection: null,
  type: null,
  capacity: null,
  address: null,
  lat: null,
  lng: null,
  cable: { cores: null, length: null, start: null, end: null },
  bundle: { no: null, type: null, length: null, start: null, end: null },
  tubeColour: null,
});

const sheetData = (
  boxes: BoxRow[],
  missing: CrossConnectionMissing[] = [],
): CrossConnectionSheet => ({
  siteId: 's',
  siteName: 'Site 1',
  cabinetKey: 'CAB1',
  cabinetName: 'Cab 1',
  boxes,
  missing,
  cabinet: {
    name: 'Cab 1',
    lat: 30.1,
    lng: 31.2,
    address: '=HYPERLINK("x")',
    boxCount: boxes.length,
    feeder: { cores: 12, length: '950', start: '4000', end: '3050' },
    feederBundle: { no: 7, type: '1×24way 7/3.5', length: '900', start: null, end: null },
    odf1Cassette: 'ODF1/C1',
    odf1Capacity: 12,
    connection: '1:12',
    lgx: '1 × 1:8',
    odf2Capacity: 144,
  },
});

async function load(data: CrossConnectionSheet) {
  const file = await new ExcelJsCrossConnection().write(data, { workOrderNumber: 'WO-7' });
  expect(xlsxPackageProblems(file)).toEqual([]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file as unknown as ArrayBuffer);
  return workbook;
}

describe('ExcelJsCrossConnection (ADR-068)', () => {
  it('has the template sheet: merges, title, heads, sources and widths', async () => {
    const book = await load(sheetData([emptyBox('Box 1', 1)]));
    expect(book.worksheets.map((s) => s.name)).toEqual([SHEET_NAME, MISSING_SHEET_NAME]);
    const sheet = book.getWorksheet(SHEET_NAME);
    if (!sheet) throw new Error('no sheet');
    expect(sheet.views[0]).toMatchObject({ rightToLeft: true, state: 'frozen', ySplit: 13 });
    expect(sheet.pageSetup.orientation).toBe('landscape');
    expect([...sheet.model.merges].sort()).toEqual(
      [
        'A1:AK1',
        'A2:L2',
        'M2:X2',
        'Y2:AK2',
        'A4:AK4',
        'A5:M5',
        'N5:Q5',
        'R5:U5',
        'V5:AA5',
        'AB5:AF5',
        'A10:AK10',
        'A11:D11',
        'E11:K11',
        'L11:M11',
        'N11:O11',
        'P11:R11',
        'S11:U11',
        'V11:AA11',
        'AB11:AE11',
        'AF11:AK11',
      ].sort(),
    );
    expect(sheet.getCell('A1').value).toBe(titleOf('Cab 1'));
    expect(String(sheet.getCell('A1').value)).not.toContain('شكل مبدئي');
    expect(sheet.getCell('A6').value).toBe('الاسم');
    expect(sheet.getCell('AF7').value).toBe('ODF2 Capacity');
    expect(sheet.getCell('AK13').value).toBe('End');
    const argb = (address: string) =>
      (sheet.getCell(address).fill as ExcelJS.FillPattern).fgColor?.argb;
    expect(argb('A6')).toBe('FFDDEBF7');
    expect(argb('B6')).toBe('FFEDEDED');
    expect(argb('M12')).toBe('FFE4DFEC');
    expect(argb('M2')).toBe('FFE4DFEC');
    expect(argb('Y2')).toBe('FFEDEDED');
    expect(argb('A4')).toBe('FF305496');
    expect(sheet.getColumn(23).width).toBe(20);
    expect(sheet.getCell('A18').value).toBeNull();
  });

  it('fills the cabinet part, leaves client columns empty, never makes a formula', async () => {
    const book = await load(sheetData([emptyBox('Box 1', 1)]));
    const sheet = book.getWorksheet(SHEET_NAME);
    if (!sheet) throw new Error('no sheet');
    expect(sheet.getCell('A8').value).toBe('Cab 1');
    expect(sheet.getCell('F8').value).toBe('Site 1');
    expect(sheet.getCell('G8').value).toBe('WO-7');
    expect(sheet.getCell('J8').value).toBe(30.1);
    expect(sheet.getCell('L8').value).toBe('=HYPERLINK("x")');
    expect(typeof sheet.getCell('L8').value).toBe('string');
    expect(sheet.getCell('M8').value).toBe(1);
    expect(sheet.getCell('R8').value).toBe(12);
    expect(sheet.getCell('S8').value).toBe(950);
    expect(sheet.getCell('V8').value).toBe(7);
    expect(sheet.getCell('W8').value).toBe('1×24way 7/3.5');
    expect(sheet.getCell('AB8').value).toBe('ODF1/C1');
    expect(sheet.getCell('AD8').value).toBe('1:12');
    expect(sheet.getCell('AE8').value).toBe('1 × 1:8');
    expect(sheet.getCell('AF8').value).toBe(144);
    for (const address of ['B8', 'C8', 'D8', 'E8', 'H8', 'I8', 'N8', 'O8', 'P8', 'Q8']) {
      expect(sheet.getCell(address).value).toBeNull();
    }
  });

  it('writes a box row with its ports and keeps client columns empty', async () => {
    const box: BoxRow = {
      ...emptyBox('Box 3', 3),
      passiveOdfPort: 1,
      odf1Cassette: 'ODF1/C1',
      odf1Port: 1,
      lgxNo: 1,
      lgxCapacity: '1:8',
      lgxPort: 3,
      odf2Cassette: 'ODF2/C1',
      odf2Port: 9,
      odf2Connection: '9-12',
      type: '8 core + splitter 1:4',
      capacity: 4,
      address: '-minus',
      lat: 30.1,
      lng: 31.2,
      cable: { cores: 4, length: '300.3', start: null, end: null },
      bundle: { no: 1, type: '1×12way 7/3.5', length: '275', start: '0', end: '275' },
      tubeColour: 'blue',
    };
    const sheet = (await load(sheetData([box]))).getWorksheet(SHEET_NAME);
    if (!sheet) throw new Error('no sheet');
    const row = (cols: string[]) => cols.map((c) => sheet.getCell(`${c}14`).value);
    expect(row(['A', 'B', 'C', 'D', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U'])).toEqual([
      1,
      'Cab 1',
      null,
      null,
      null,
      1,
      'ODF1/C1',
      1,
      1,
      '1:8',
      3,
      'ODF2/C1',
      9,
      '9-12',
    ]);
    expect(row(['V', 'W', 'X', 'Y', 'Z', 'AA', 'AB', 'AC', 'AD', 'AE'])).toEqual([
      3,
      '8 core + splitter 1:4',
      4,
      '-minus',
      30.1,
      31.2,
      4,
      300.3,
      null,
      null,
    ]);
    expect(row(['AF', 'AG', 'AH', 'AI', 'AJ', 'AK'])).toEqual([
      1,
      '1×12way 7/3.5',
      'blue',
      275,
      0,
      275,
    ]);
  });

  it('has the sheet of what is missing, with one line when nothing is', async () => {
    const none = (await load(sheetData([]))).getWorksheet(MISSING_SHEET_NAME);
    expect(none?.getCell('A1').value).toBe('البوكس / الكابينة');
    expect(none?.getCell('E1').value).toBe('تاريخ الشغل');
    expect(none?.getCell('A2').value).toBe(NO_MISSING_TEXT);
    expect(none?.rowCount).toBe(2);
    const some = (
      await load(
        sheetData(
          [],
          [
            {
              boxName: null,
              field: 'cabinet_gps',
              reason: 'not_recorded',
              comment: null,
              workDate: null,
            },
            {
              boxName: 'Box 2',
              field: 'box',
              reason: 'returned',
              comment: '=bad',
              workDate: '2026-11-03',
            },
          ],
        ),
      )
    ).getWorksheet(MISSING_SHEET_NAME);
    expect(some?.getCell('A2').value).toBe('Cab 1');
    expect(some?.getCell('B2').value).toBe(FIELD_LABELS.cabinet_gps);
    expect(some?.getCell('A3').value).toBe('Box 2');
    expect(some?.getCell('C3').value).toBe(REASON_LABELS.returned);
    expect(some?.getCell('D3').value).toBe('=bad');
    expect(some?.getCell('E3').value).toBe('2026-11-03');
    expect(some?.views[0]).toMatchObject({ state: 'frozen', ySplit: 1, rightToLeft: true });
  });

  it('has an Arabic text for every field and reason', () => {
    for (const field of CROSS_CONNECTION_FIELDS) expect(FIELD_LABELS[field]).toMatch(/\S/);
    for (const reason of CROSS_CONNECTION_REASONS) expect(REASON_LABELS[reason]).toMatch(/\S/);
  });
});
