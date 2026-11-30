import { describe, expect, it } from 'vitest';
import type { RawCell, RawWorkbook } from '../../work-orders/domain/import/raw-workbook.js';
import { MAX_SHEET_PROBLEMS, parseMaterialsSheet } from './materials-sheet.js';

const text = (value: string): RawCell => ({ kind: 'text', value });

/** One sheet; each entry is [Excel row number, cells]. */
const book = (...sheets: Array<Array<[number, RawCell[]]>>): RawWorkbook => ({
  sheets: sheets.map((rows, index) => ({ name: `S${index}`, rows: new Map(rows) })),
});
const header: RawCell[] = [text('الصنف'), text('الوحدة')];

describe('parseMaterialsSheet', () => {
  it('reads the rows under the headers, collapsing the inner whitespace of the name', () => {
    const parsed = parseMaterialsSheet(
      book([
        [1, [text('title')]],
        [3, header],
        [4, [text('  ODF   144 '), text(' عدد ')]],
        [5, [null, null]],
        [6, [text('ABF 36'), text('متر')]],
      ]),
    );
    expect(parsed).toEqual({
      ok: true,
      rows: [
        { key: 'odf 144', name: 'ODF 144', unit: 'عدد' },
        { key: 'abf 36', name: 'ABF 36', unit: 'متر' },
      ],
    });
  });

  it('finds the headers in any column and ignores the other columns, by letter form', () => {
    const parsed = parseMaterialsSheet(
      book([
        [2, [text('م'), text('الوحدة'), text('x'), text('الصّنف')]],
        [3, [{ kind: 'number', value: 1 }, text('عدد'), null, text('Rack 42U')]],
      ]),
    );
    expect(parsed).toMatchObject({ ok: true, rows: [{ name: 'Rack 42U', unit: 'عدد' }] });
  });

  it('uses the first sheet that holds both headers', () => {
    const parsed = parseMaterialsSheet(
      book(
        [[1, [text('nothing')]]],
        [
          [1, header],
          [2, [text('A'), text('u')]],
        ],
      ),
    );
    expect(parsed).toMatchObject({ ok: true, rows: [{ name: 'A' }] });
  });

  it('refuses a workbook without both headers', () => {
    expect(parseMaterialsSheet(book([[1, [text('الصنف')]]]))).toEqual({
      ok: false,
      problems: [{ problem: 'header_missing', row: 0, name: null }],
    });
  });

  it('refuses a sheet with no material', () => {
    expect(
      parseMaterialsSheet(
        book([
          [1, header],
          [2, [null, text('  ')]],
        ]),
      ),
    ).toEqual({
      ok: false,
      problems: [{ problem: 'empty', row: 0, name: null }],
    });
  });

  it('lists every problem of the rows', () => {
    const parsed = parseMaterialsSheet(
      book([
        [1, header],
        [2, [null, text('عدد')]],
        [3, [text('Joint 36'), null]],
        [4, [text('Joint 36'), text('عدد')]],
        [5, [text('joint  36'), text('متر')]],
        [6, [text('Joint 36'), text('عدد')]],
        [7, [text('Bad\u0007name'), text('عدد')]],
        [8, [text('Formula'), { kind: 'unresolved' }]],
        [9, [text('x'.repeat(301)), text('عدد')]],
      ]),
    );
    expect(parsed).toEqual({
      ok: false,
      problems: [
        { problem: 'name_missing', row: 2, name: null },
        { problem: 'unit_missing', row: 3, name: 'Joint 36' },
        { problem: 'duplicate', row: 5, name: 'joint 36' },
        { problem: 'invalid_text', row: 7, name: 'Bad\u0007name' },
        { problem: 'invalid_text', row: 8, name: 'Formula' },
        { problem: 'invalid_text', row: 9, name: 'x'.repeat(301) },
      ],
    });
  });

  it('treats a name that differs only by the key as the same material', () => {
    const parsed = parseMaterialsSheet(
      book([
        [1, header],
        [2, [text('Gas Block 7\\3.5'), text('عدد')]],
        [3, [text('Gas Block 3.5/7'), text('عدد')]],
      ]),
    );
    expect(parsed).toMatchObject({ ok: true, rows: [{ key: 'gas block 7/3.5' }] });
  });

  it('refuses more than 2000 materials', () => {
    const rows: Array<[number, RawCell[]]> = [[1, header]];
    for (let i = 0; i < 2001; i += 1) rows.push([i + 2, [text(`Item ${i}`), text('عدد')]]);
    expect(parseMaterialsSheet(book(rows))).toEqual({
      ok: false,
      problems: [{ problem: 'too_many', row: 0, name: null }],
    });
  });

  it('cuts the list of problems', () => {
    const rows: Array<[number, RawCell[]]> = [[1, header]];
    for (let i = 0; i < 300; i += 1) rows.push([i + 2, [null, text('عدد')]]);
    const parsed = parseMaterialsSheet(book(rows));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.problems).toHaveLength(MAX_SHEET_PROBLEMS);
  });
});
