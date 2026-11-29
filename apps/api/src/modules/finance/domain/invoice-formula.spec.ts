import { describe, expect, it } from 'vitest';
import {
  addressOf,
  addToReference,
  columnLetters,
  columnNumber,
  decimalOfNumber,
  divideExact,
  evaluateFormula,
  exactNumberOrNull,
  invoiceDate,
  rowPlan,
  shiftFormulaRows,
  withFormulaPercent,
  withHeaderValue,
  withLabelPercent,
  type CellResolver,
  type FormulaValue,
} from './invoice-formula.js';

describe('columns', () => {
  it('converts letters and numbers both ways', () => {
    expect([1, 7, 26, 27, 52, 703].map(columnLetters)).toEqual(['A', 'G', 'Z', 'AA', 'AZ', 'AAA']);
    expect(['A', 'g', 'Z', 'AA', 'AAA'].map(columnNumber)).toEqual([1, 7, 26, 27, 703]);
    expect(addressOf(7, 18)).toBe('G18');
  });
});

describe('rowPlan', () => {
  // Template: civil items 8-17 (10 rows), installation items 20-28 (9 rows), planning after 29.
  const plan = rowPlan([
    { oldFirst: 8, oldCount: 10, newCount: 3 },
    { oldFirst: 20, oldCount: 9, newCount: 12 },
    { oldFirst: 30, oldCount: 0, newCount: 4 },
  ]);

  it('moves kept rows by the replacements before them', () => {
    expect(plan.keptRow(7)).toBe(7);
    expect(plan.keptRow(18)).toBe(11); // civil subtotal: −7
    expect(plan.keptRow(19)).toBe(12);
    expect(plan.keptRow(29)).toBe(25); // installation subtotal: −7 +3
    expect(plan.keptRow(30)).toBe(30); // works total: +4 for planning
    expect(plan.keptRow(12)).toBeNull();
    expect(plan.newLastRow(40)).toBe(40);
  });

  it('maps a replaced row to its block: start, end and clamped point', () => {
    expect(plan.newFirst(0)).toBe(8);
    expect(plan.newFirst(1)).toBe(13);
    expect(plan.newFirst(2)).toBe(26);
    expect(plan.start(17)).toBe(8);
    expect(plan.end(8)).toBe(10);
    expect(plan.end(17)).toBe(10);
    expect(plan.end(28)).toBe(24);
    expect(plan.point(9)).toBe(9);
    expect(plan.point(17)).toBe(10);
  });

  it('an empty replacement inserts rows before its first row', () => {
    const insert = rowPlan([{ oldFirst: 5, oldCount: 0, newCount: 2 }]);
    expect(insert.keptRow(4)).toBe(4);
    expect(insert.keptRow(5)).toBe(7);
    expect(insert.newFirst(0)).toBe(5);
  });

  it('refuses overlapping replacements', () => {
    expect(() =>
      rowPlan([
        { oldFirst: 5, oldCount: 3, newCount: 1 },
        { oldFirst: 6, oldCount: 1, newCount: 1 },
      ]),
    ).toThrow(RangeError);
    expect(() => rowPlan([]).newFirst(0)).toThrow(RangeError);
  });
});

describe('shiftFormulaRows', () => {
  const plan = rowPlan([
    { oldFirst: 8, oldCount: 2, newCount: 5 },
    { oldFirst: 12, oldCount: 2, newCount: 1 },
  ]);
  const shift = (formula: string, own = 'Inv') => shiftFormulaRows(formula, plan, 'Inv', own);

  it('extends a range over the template item rows to the written rows', () => {
    expect(shift('SUM(G8:G9)')).toBe('SUM(G8:G12)');
    expect(shift('SUM(G12:G13)')).toBe('SUM(G15:G15)');
    expect(shift('SUM(G10+G14)')).toBe('SUM(G13+G16)');
    expect(shift('SUM($G$8:$G$9)*2')).toBe('SUM($G$8:$G$12)*2');
    expect(shift('G16*15/100')).toBe('G18*15/100');
  });

  it('keeps strings, functions, whole columns and other sheets', () => {
    expect(shift('IFERROR(VLOOKUP(B10,\'BOQ\'!A:G,4,0),"G10")')).toBe(
      'IFERROR(VLOOKUP(B13,\'BOQ\'!A:G,4,0),"G10")',
    );
    expect(shift("'BOQ'!A10+LOG10(A10)")).toBe("'BOQ'!A10+LOG10(A13)");
    expect(shift('A:A')).toBe('A:A');
    expect(shift('SUM(10:11)')).toBe('SUM(13:14)');
  });

  it('shifts references to the invoice sheet from another sheet', () => {
    expect(shift("'Inv'!G14*2+G14", 'Other')).toBe("'Inv'!G16*2+G14");
    expect(shift("'It''s'!G14", 'Other')).toBe("'It''s'!G14");
    expect(shiftFormulaRows("'It''s'!G14", plan, "It's", 'x')).toBe("'It''s'!G16");
    expect(shift('Inv!G14', 'Other')).toBe('Inv!G16');
  });
});

describe('addToReference', () => {
  it('adds the term where the subtotal is counted, else wraps the formula', () => {
    expect(addToReference('SUM(G18+G29)', 7, 29, 'G33')).toBe('SUM(G18+(G29+G33))');
    expect(addToReference('G18+$G$29*1', 7, 29, 'G33')).toBe('G18+($G$29+G33)*1');
    expect(addToReference('SUM(G8:G29)', 7, 29, 'G33')).toBe('(SUM(G8:G29))+G33');
    expect(addToReference("'X'!G29+G1", 7, 29, 'G33')).toBe("('X'!G29+G1)+G33");
  });
});

describe('exact numbers', () => {
  it('a decimal becomes a JS number only when no digit is lost', () => {
    expect(exactNumberOrNull('12.3456')).toBe(12.3456);
    expect(exactNumberOrNull('2846.368')).toBe(2846.368);
    expect(exactNumberOrNull('123456789.123456')).toBe(123456789.123456);
    expect(exactNumberOrNull('0.000001')).toBe(0.000001);
    expect(exactNumberOrNull('1000000000000000000')).toBe(1e18);
    expect(exactNumberOrNull('1234567890.1234567')).toBeNull();
    expect(exactNumberOrNull('12345678901234.5678')).toBeNull();
  });

  it('reads a template number back as its decimal', () => {
    expect(decimalOfNumber(15)).toBe('15');
    expect(decimalOfNumber(0.14)).toBe('0.14');
    expect(decimalOfNumber(1e21)).toBeNull();
    expect(decimalOfNumber(Number.NaN)).toBeNull();
  });

  it('divides exactly or says it cannot', () => {
    expect(divideExact('48133.400724', '100')).toBe('481.33400724');
    expect(divideExact('1', '8')).toBe('0.125');
    expect(divideExact('-3', '0.6')).toBe('-5');
    expect(divideExact('3', '-0.6')).toBe('-5');
    expect(divideExact('1', '3')).toBeNull();
    expect(divideExact('1', '0')).toBeNull();
  });
});

describe('evaluateFormula', () => {
  const cells: Record<string, FormulaValue> = {
    G8: { kind: 'number', value: '11385.472' },
    G9: { kind: 'number', value: '24097.04652' },
    G10: { kind: 'text', value: 'note' },
    G11: { kind: 'empty' },
    G12: { kind: 'error' },
    E1: { kind: 'text', value: '12345678901234.5678' },
    H1: { kind: 'unknown' },
  };
  const resolver: CellResolver = {
    cell: (sheet, column, row) =>
      sheet === 'BOQ'
        ? { kind: 'number', value: '2' }
        : (cells[`${columnLetters(column)}${row}`] ?? { kind: 'empty' }),
  };
  const evaluate = (formula: string) => evaluateFormula(formula, resolver);

  it('sums ranges exactly, skipping text and empty cells', () => {
    expect(evaluate('SUM(G8:G11)')).toBe('35482.51852');
    expect(evaluate('=SUM(G8,G9)+0')).toBe('35482.51852');
    expect(evaluate('SUM(G8+G9)')).toBe('35482.51852');
    expect(evaluate('SUM(G8:G12)')).toBeNull();
  });

  it('follows the client footer: علاوة, VAT %, grand total', () => {
    expect(evaluate('G8*15/100')).toBe('1707.8208');
    expect(evaluate('G8*14%')).toBe('1593.96608');
    expect(evaluate('(G8+G9)*-1')).toBe('-35482.51852');
    expect(evaluate('-G8+ +G8')).toBe('0');
    expect(evaluate("'BOQ'!A1*G8")).toBe('22770.944');
  });

  it('IFERROR, ROUND and numeric text', () => {
    expect(evaluate('IFERROR(G10*2,"")')).toBeNull();
    expect(evaluate('IFERROR(G10*2,5)')).toBe('5');
    expect(evaluate('IFERROR(G8/0,1)')).toBe('1');
    expect(evaluate('ROUND(G9,2)')).toBe('24097.05');
    expect(evaluate('E1*2')).toBe('24691357802469.1356');
    expect(evaluate('G11+1')).toBe('1');
  });

  it('gives up on what it cannot evaluate exactly', () => {
    expect(evaluate('VLOOKUP(B8,A:G,4,0)')).toBeNull();
    expect(evaluate('G8/3')).toBeNull();
    expect(evaluate('G8&"x"')).toBeNull();
    expect(evaluate('H1+1')).toBeNull();
    expect(evaluate('1E3')).toBeNull();
    expect(evaluate('"a"')).toBeNull();
    expect(evaluate('ROUND(G8,-1)')).toBeNull();
    expect(evaluate('SUM(G8')).toBeNull();
    expect(evaluate('G8 G9')).toBeNull();
    expect(evaluate('#')).toBeNull();
  });
});

describe('header cells', () => {
  it('puts the value after the label, replacing an old value', () => {
    expect(withHeaderValue('أمر تكليف : 13', 9, '7')).toBe('أمر تكليف : 7');
    expect(withHeaderValue('فاتورة  رقم ( 55 ) ', 11, '56')).toBe('فاتورة  رقم ( 56 )');
    expect(withHeaderValue('بتاريخ : ', 6, '29/11/2026')).toBe('بتاريخ : 29/11/2026');
    expect(withHeaderValue('موقع', 4, 'S')).toBe('موقع : S');
    expect(withHeaderValue('سنترال: قديم', 6, 'C - محافظة G')).toBe('سنترال: C - محافظة G');
    expect(withHeaderValue('فاتورة رقم[ ]', 10, '3')).toBe('فاتورة رقم [ 3 ]');
  });

  it('formats the issue date dd/mm/yyyy', () => {
    expect(invoiceDate('2026-11-29')).toBe('29/11/2026');
  });
});

describe('withFormulaPercent (the work order علاوة %, the contract VAT %)', () => {
  it('rewrites «N/100», «N%» and a factor «0.N» in place, the rest is the client formula', () => {
    expect(withFormulaPercent('G15*15/100', '0')).toBe('G15*0/100');
    expect(withFormulaPercent('G15*15/100', '12.5')).toBe('G15*12.5/100');
    expect(withFormulaPercent('G15 * 15 / 100', '15')).toBe('G15 * 15 / 100');
    expect(withFormulaPercent('G17*14%', '10')).toBe('G17*10%');
    expect(withFormulaPercent('14%*G17', '14')).toBe('14%*G17');
    expect(withFormulaPercent('ROUND(G17*14%,2)', '12.25')).toBe('ROUND(G17*12.25%,2)');
    expect(withFormulaPercent('G17*0.14', '10')).toBe('G17*0.1');
    expect(withFormulaPercent('0.15*G17', '0')).toBe('0*G17');
    expect(withFormulaPercent('G17*(15/100)', '7.5')).toBe('G17*(7.5/100)');
    // References, sheet names and strings are never touched.
    expect(withFormulaPercent('\'Sheet 15\'!G15*15%+0*LEN("15%")', '5')).toBe(
      '\'Sheet 15\'!G15*5%+0*LEN("15%")',
    );
    expect(withFormulaPercent('G15*15%+G16*15%', '9')).toBe('G15*9%+G16*9%');
  });

  it('is null when the formula holds no rate or several different ones', () => {
    expect(withFormulaPercent('G15*H16', '15')).toBeNull();
    expect(withFormulaPercent('G15*H16/100', '15')).toBeNull();
    expect(withFormulaPercent('G18+G17', '15')).toBeNull();
    expect(withFormulaPercent('G17*1.14', '14')).toBeNull();
    expect(withFormulaPercent('G15*15%+G16*14%', '9')).toBeNull();
  });

  it('the rewritten formula evaluates to the exact percentage of its base', () => {
    const resolver: CellResolver = { cell: () => ({ kind: 'number', value: '223.5' }) };
    const at = (formula: string | null) => evaluateFormula(formula ?? '', resolver);
    expect(at(withFormulaPercent('G15*15/100', '12.5'))).toBe('27.9375');
    expect(at(withFormulaPercent('G15*15/100', '0'))).toBe('0');
    expect(at(withFormulaPercent('G17*14%', '14'))).toBe('31.29');
    expect(at(withFormulaPercent('G17*0.14', '12.5'))).toBe('27.9375');
  });
});

describe('withLabelPercent', () => {
  it('rewrites the rate a label shows and keeps the rest', () => {
    expect(withLabelPercent('قيمة 15% علاوة', '0')).toBe('قيمة 0% علاوة');
    expect(withLabelPercent('قيمة 15% علاوة', '12.5')).toBe('قيمة 12.5% علاوة');
    expect(withLabelPercent('ضريبة القيمة المضافة 14% ', '14')).toBe('ضريبة القيمة المضافة 14% ');
    expect(withLabelPercent('ضريبة القيمة المضافة 14 % ', '10')).toBe('ضريبة القيمة المضافة 10 % ');
    expect(withLabelPercent('علاوة ١٥٪', '7.5')).toBe('علاوة 7.5٪');
    expect(withLabelPercent('علاوة %15', '5')).toBe('علاوة %5');
    expect(withLabelPercent('قيمة العلاوة', '15')).toBe('قيمة العلاوة');
  });
});
