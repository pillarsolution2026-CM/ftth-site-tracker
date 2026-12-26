import { describe, expect, it } from 'vitest';
import {
  buildTakeoffSheets,
  pointName,
  type DrawingNetwork,
  type SheetItem,
  type SheetRow,
  type SheetSource,
  numberedNetworks,
} from './takeoff-sheets.js';

function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('missing value');
  return value;
}

const SITE = 'site-1';
const SEC = 'drawing-sec';
const GEN = 'drawing-gen';

// Cab 1-4 ─r1─ CN-1 ─r2─ Box 1 ; CN-1 ─r3─ Box 2 ; Cab ─r4─ Box 3 ; r5 alone (bare ends).
const secondary: DrawingNetwork = {
  drawingId: SEC,
  points: [
    { featureId: 'cab', featureType: 'cabinet', name: 'Cab 1-4', cabinetKey: '1-4' },
    { featureId: 'cn1', featureType: 'joint', name: 'CN-1', cabinetKey: null },
    { featureId: 'b1', featureType: 'box', name: 'Box 1', cabinetKey: null },
    { featureId: 'b2', featureType: 'box', name: 'Box 2', cabinetKey: null },
    { featureId: 'b3', featureType: 'box', name: 'Box 3', cabinetKey: null },
  ],
  routes: [
    { featureId: 'r1', start: 'cn1', end: 'cab' },
    { featureId: 'r2', start: 'cn1', end: 'b1' },
    { featureId: 'r3', start: 'b2', end: 'cn1' },
    { featureId: 'r4', start: 'cab', end: 'b3' },
    { featureId: 'r5', start: 'xy:1', end: 'xy:2' },
  ],
};

// DH-1 ─g1─ HH-2 ─g2─ Cab 1-4 (General).
const generalNet: DrawingNetwork = {
  drawingId: GEN,
  points: [
    { featureId: 'dh1', featureType: 'hhi', name: 'DH-1', cabinetKey: null },
    { featureId: 'hh2', featureType: 'hhi', name: 'HH-2', cabinetKey: null },
    { featureId: 'gcab', featureType: 'cabinet', name: 'Cab 1-4', cabinetKey: '1-4' },
  ],
  routes: [
    { featureId: 'g2', start: 'gcab', end: 'hh2' },
    { featureId: 'g1', start: 'hh2', end: 'dh1' },
  ],
};

function item(id: string, position: number, quantity: string, addedBackCut = '0'): SheetItem {
  return {
    workOrderItemId: id,
    position,
    code: id,
    description: id,
    unit: 'm',
    quantity,
    addedBackCut,
  };
}

function src(
  featureId: string,
  featureType: string,
  itemId: string,
  quantity: string,
  extra: Partial<SheetSource> = {},
): SheetSource {
  return {
    workOrderItemId: itemId,
    quantity,
    siteId: SITE,
    drawingId: SEC,
    drawingKind: 'secondary',
    featureId,
    featureType,
    cabinetKey: '1-4',
    dimensions: null,
    ...extra,
  };
}

const label = (row: SheetRow) =>
  row.label.kind === 'route' ? `${row.label.from} → ${row.label.to}` : row.label.kind;
const qty = (row: SheetRow, itemId: string) => row.cells.get(itemId)?.quantity;

describe('civil takeoff sheets (ADR-063 part 5-B)', () => {
  const items = [
    item('dig', 1, '9.45'),
    item('b12', 2, '30'),
    item('conn', 3, '2'),
    item('base', 4, '1'),
    item('hh', 5, '1', '0'),
  ];
  const sources: SheetSource[] = [
    src('r1', 'route', 'dig', '3.15', {
      dimensions: { lengthM: '10', widthM: '0.35', depthM: '0.9' },
    }),
    src('r1', 'route', 'dig', '3.15', {
      dimensions: { lengthM: '10', widthM: '0.35', depthM: '0.9' },
    }),
    src('r2', 'route', 'b12', '10'),
    src('r3', 'route', 'b12', '5'),
    src('b2', 'box', 'conn', '1'),
    src('r4', 'route', 'b12', '12'),
    src('r5', 'route', 'b12', '3'),
    src('cab', 'cabinet', 'base', '1'),
    src('r4', 'route', 'dig', '3.15'),
    src('hh2', 'hhi', 'hh', '1', { drawingId: GEN, drawingKind: 'general', cabinetKey: null }),
    src('g1', 'route', 'conn', '1', { drawingId: GEN, drawingKind: 'general', cabinetKey: null }),
  ];
  const book = buildTakeoffSheets({
    kind: 'civil',
    items,
    sources,
    networks: [secondary, generalNet],
    cabinets: [{ siteId: SITE, cabinetName: '1-4' }],
    rowsPerPage: () => 20,
  });
  const cab = must(book.cabinets[0]);

  it('makes one page per route leaving the cabinet, rows walked outward', () => {
    expect(cab.pages.map((p) => p.kind)).toEqual(['route', 'route', 'unattached']);
    expect(must(cab.pages[0]).rows.map(label)).toEqual([
      'Cab 1-4 → CN-1',
      'CN-1 → Box 1',
      'CN-1 → Box 2',
    ]);
    expect(must(cab.pages[1]).rows.map(label)).toEqual(['Cab 1-4 → Box 3']);
  });

  it('puts box work on the row of the route that reaches it', () => {
    const row = must(must(cab.pages[0]).rows[2]);
    expect(qty(row, 'b12')).toBe('5');
    expect(qty(row, 'conn')).toBe('1');
  });

  it('keeps the dimensions of dimensioned lines taken whole', () => {
    const cell = must(must(must(cab.pages[0]).rows[0]).cells.get('dig'));
    expect(cell).toEqual({ quantity: '6.3', lengthM: '20', widthM: '0.35', depthM: '0.9' });
    expect(must(must(must(cab.pages[1]).rows[0]).cells.get('dig')).lengthM).toBeNull();
  });

  it('prints only the columns used on each page', () => {
    expect(must(cab.pages[0]).columns).toEqual(['dig', 'b12', 'conn']);
    expect(must(cab.pages[1]).columns).toEqual(['dig', 'b12']);
  });

  it('cabinet page: a row per page, the cabinet row, then the total', () => {
    expect(cab.summary.rows.map((r) => r.label)).toEqual([
      { kind: 'page', pageNo: 1 },
      { kind: 'page', pageNo: 2 },
      { kind: 'page', pageNo: 3 },
      { kind: 'cabinet' },
    ]);
    expect(cab.total.get('b12')).toBe('30');
    expect(cab.total.get('base')).toBe('1');
  });

  it('General: rows walked from the end element, room work on the route reaching it', () => {
    expect(must(must(book.main).pages[0]).rows.map(label)).toEqual([
      'Cab 1-4 → HH-2',
      'HH-2 → DH-1',
    ]);
    expect(qty(must(must(must(book.main).pages[0]).rows[0]), 'hh')).toBe('1');
  });

  it('total sheet equals the certificate lines', () => {
    expect(book.summary.rows.map((r) => r.label.kind)).toEqual(['cabinetSheet', 'main']);
    expect(book.summary.total.get('conn')).toBe('2');
  });

  it('refuses a book whose sheets do not add up to the certificate', () => {
    expect(() =>
      buildTakeoffSheets({
        kind: 'civil',
        items: [item('b12', 1, '31')],
        sources,
        networks: [secondary],
        cabinets: [{ siteId: SITE, cabinetName: '1-4' }],
        rowsPerPage: () => 20,
      }),
    ).toThrow(/b12/);
  });
});

describe('installation takeoff sheets (ADR-063 part 5-B)', () => {
  const items = [
    item('blow', 1, '60'),
    item('box', 2, '3'),
    item('odf', 3, '1', '0'),
    item('sp', 4, '2', '1'),
  ];
  const sources: SheetSource[] = [
    src('r2', 'route', 'blow', '20'),
    src('r3', 'route', 'blow', '25'),
    src('r4', 'route', 'blow', '15'),
    src('b1', 'box', 'box', '1'),
    src('b2', 'box', 'box', '1'),
    src('b3', 'box', 'box', '1'),
    src('cab', 'cabinet', 'odf', '1'),
    src('cab', 'cabinet', 'sp', '1'),
  ];
  const build = (rows: number) =>
    buildTakeoffSheets({
      kind: 'installation',
      items,
      sources,
      networks: [secondary],
      cabinets: [{ siteId: SITE, cabinetName: '1-4' }],
      rowsPerPage: () => rows,
    });

  it('rows Cab → element, the cabinet row first, route and box work together', () => {
    const page = must(must(build(20).cabinets[0]).pages[0]);
    expect(page.rows.map(label)).toEqual([
      'cabinet',
      'Cab 1-4 → Box 1',
      'Cab 1-4 → Box 2',
      'Cab 1-4 → Box 3',
    ]);
    expect(qty(must(page.rows[1]), 'blow')).toBe('20');
    expect(qty(must(page.rows[1]), 'box')).toBe('1');
  });

  it('splits rows by what fits on A4, same columns on every page, page totals', () => {
    const cab = must(build(3).cabinets[0]);
    expect(cab.pages.map((p) => p.rows.length)).toEqual([3, 1]);
    expect(must(cab.pages[1]).columns).toEqual(['blow', 'box', 'odf', 'sp']);
    expect(must(cab.pages[1]).total.get('blow')).toBe('15');
    expect(cab.summary.rows.map((r) => r.label.kind)).toEqual(['page', 'page']);
  });

  it('adds the client cut added back as its own total row', () => {
    const book = build(20);
    expect(book.summary.rows.map((r) => r.label.kind)).toEqual(['cabinetSheet', 'addedBack']);
    expect(book.summary.total.get('sp')).toBe('2');
  });
});

describe('row labels and rings', () => {
  it('names the point elements', () => {
    const base = { code: null, readingNumber: null, readingName: null, readingType: null };
    expect(pointName({ ...base, featureType: 'box', code: '1-4/9', readingNumber: '9' })).toBe(
      'Box 9',
    );
    expect(pointName({ ...base, featureType: 'cabinet', code: '1-4' })).toBe('Cab 1-4');
    expect(pointName({ ...base, featureType: 'hhi', code: '12', readingType: 'DH' })).toBe('DH 12');
    expect(pointName({ ...base, featureType: 'hhi', code: '7', readingType: 'HH-I' })).toBe('HH 7');
    expect(pointName({ ...base, featureType: 'joint', code: 'CN-02' })).toBe('CN-02');
  });

  it('reads work on a ring as work on the route it sits on', () => {
    const network: DrawingNetwork = {
      ...secondary,
      points: [
        ...secondary.points,
        { featureId: 'ring', featureType: 'ring', name: 'ring', cabinetKey: null, onRoute: 'r4' },
      ],
    };
    const book = buildTakeoffSheets({
      kind: 'civil',
      items: [item('b12', 1, '4')],
      sources: [src('ring', 'ring', 'b12', '4')],
      networks: [network],
      cabinets: [{ siteId: SITE, cabinetName: '1-4' }],
      rowsPerPage: () => 20,
    });
    expect(must(must(book.cabinets[0]).pages[0]).rows.map(label)).toEqual(['Cab 1-4 → Box 3']);
  });
});

describe('the numbers a version gave (ADR-097)', () => {
  it('name its boxes and رينج; every other point keeps its own name', () => {
    const point = (featureId: string, featureType: string, name: string) => ({
      featureId,
      featureType,
      name,
      cabinetKey: null,
    });
    const row = (featureId: string, kind: 'box' | 'ring', number: number, code: string) => ({
      featureId,
      siteId: 's',
      cabinetName: '1-4',
      kind,
      planCode: null,
      number,
      code,
      proposed: number,
    });
    const [network] = numberedNetworks(
      [
        {
          drawingId: 'd',
          points: [
            point('a', 'box', 'Box 9'),
            point('b', 'ring', 'ring'),
            point('c', 'cabinet', 'Cab 1-4'),
          ],
          routes: [],
        },
      ],
      [row('a', 'box', 2, '1-4/2'), row('b', 'ring', 1, 'R1')],
    );
    expect(network?.points.map((p) => p.name)).toEqual(['Box 2', 'R1', 'Cab 1-4']);
  });
});
