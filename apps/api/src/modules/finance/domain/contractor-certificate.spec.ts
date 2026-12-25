import { addExact, type ContractorCertificateScope } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  assertContractorFiguresAddUp,
  computeContractorCertificate,
  contractorOpenFlags,
  contractorScopeKey,
  contractorScopeRefusal,
  contractorStatusRefusal,
  overlappingContractorPicks,
  type ContractorCandidateLine,
  type ContractorDetailRow,
  type ContractorItemFacts,
  type DrawnIn,
} from './contractor-certificate.js';

const SITES = [
  { id: 'A', name: 'Site A' },
  { id: 'B', name: 'Site B' },
];
const item = (
  id: string,
  lineNo: number,
  workType: ContractorItemFacts['workType'],
): ContractorItemFacts => ({
  workOrderItemId: id,
  lineNo,
  code: id.toUpperCase(),
  description: `${id} description`,
  unit: 'm',
  workType,
});
const ITEMS = [
  item('plan', 1, 'planning'),
  item('c2', 3, 'civil'),
  item('c1', 2, 'civil'),
  item('i1', 4, 'installation'),
  item('old', 5, null),
];
const DRAWN: DrawnIn = {
  cabinets: [
    { siteId: 'A', key: '1-4', drawingId: 'secA' },
    { siteId: 'A', key: '1-10', drawingId: 'secA' },
    { siteId: 'B', key: '1-4', drawingId: 'secB' },
  ],
  elements: [{ featureId: 'route', drawingId: 'genA' }],
};

let counter = 0;
/** A line on a Secondary element of cabinet 1-4 of site A unless overridden. */
function line(over: Partial<ContractorCandidateLine> = {}): ContractorCandidateLine {
  counter += 1;
  return {
    updateId: `u${counter}`,
    lineNo: 1,
    workOrderItemId: 'c1',
    workType: 'civil',
    siteId: 'A',
    drawingId: 'secA',
    drawingKind: 'secondary',
    planningDrawingId: null,
    featureId: `f${counter}`,
    featureType: 'box',
    featureCode: null,
    cabinetKey: '1-4',
    open: '1',
    unitPrice: '10',
    scope: null,
    supervisorId: 's1',
    supervisorName: 'Ahmed',
    ...over,
  };
}
const planning = (drawingId: string, over: Partial<ContractorCandidateLine> = {}) =>
  line({
    workOrderItemId: 'plan',
    workType: 'planning',
    drawingId,
    planningDrawingId: drawingId,
    featureId: null,
    featureType: null,
    cabinetKey: null,
    ...over,
  });
const general = (over: Partial<ContractorCandidateLine> = {}) =>
  line({
    drawingId: 'genA',
    drawingKind: 'general',
    featureId: 'route',
    featureType: 'route',
    cabinetKey: null,
    ...over,
  });
function scope(over: Partial<ContractorCertificateScope> = {}): ContractorCertificateScope {
  return {
    siteIds: ['A'],
    cabinets: [{ siteId: 'A', cabinetName: '1-4' }],
    mainElementFeatureIds: [],
    ...over,
  };
}
const compute = (
  lines: ContractorCandidateLine[],
  over: Partial<ContractorCertificateScope> = {},
  drawn: DrawnIn = DRAWN,
) => computeContractorCertificate({ scope: scope(over), lines, items: ITEMS, sites: SITES, drawn });
const rows = (result: ReturnType<typeof compute>) =>
  result.lines.map((l) => [l.workOrderItemId, l.quantity, l.unitPrice, l.lineTotal]);

describe('computeContractorCertificate', () => {
  it('takes every work type of a picked cabinet, uncapped, one row per item and price', () => {
    const result = compute([
      line({ open: '2.5', unitPrice: '10' }),
      line({ open: '1.5', unitPrice: '10.000' }),
      line({ open: '3', unitPrice: '12.5' }),
      line({ workOrderItemId: 'i1', workType: 'installation', open: '1', unitPrice: '7' }),
      line({ workOrderItemId: 'c2', open: '1.2345', unitPrice: '3.123456' }),
      line({ cabinetKey: '1-10', open: '99' }),
    ]);
    expect(rows(result)).toEqual([
      ['c1', '4', '10', '40'],
      ['c1', '3', '12.5', '37.5'],
      ['c2', '1.2345', '3.123456', '3.855906432'],
      ['i1', '1', '7', '7'],
    ]);
    expect(result.total).toBe('88.355906432');
    expect(result.sources).toHaveLength(5);
    expect(result.sources[1]?.unitPrice).toBe('10');
  });

  it('names the scope of each row, and keeps two scopes of one item and price apart (ADR-093)', () => {
    // User test 2026-12-23, item 15: a splice row read «تركيب بوكسيات …» with no «لحام البوكس».
    const result = compute([
      line({ workOrderItemId: 'i1', workType: 'installation', scope: 'لحام البوكس', open: '2' }),
      line({ workOrderItemId: 'i1', workType: 'installation', scope: 'تركيب البوكس', open: '3' }),
      line({ workOrderItemId: 'i1', workType: 'installation', scope: ' لحام  البوكس ', open: '1' }),
      line({ open: '4' }),
    ]);
    expect(result.lines.map((l) => [l.workOrderItemId, l.scope, l.quantity, l.lineTotal])).toEqual([
      ['c1', null, '4', '40'],
      ['i1', 'تركيب البوكس', '3', '30'],
      ['i1', 'لحام البوكس', '3', '30'],
    ]);
    expect(result.detail.map((d) => [d.workOrderItemId, d.scope, d.quantity])).toEqual([
      ['c1', null, '4'],
      ['i1', 'تركيب البوكس', '3'],
      ['i1', 'لحام البوكس', '3'],
    ]);
    // Each taken execution line points at its own row by the scope's key.
    expect(result.sources.map((x) => [x.workOrderItemId, contractorScopeKey(x.scope)])).toEqual([
      ['i1', contractorScopeKey('لحام البوكس')],
      ['i1', contractorScopeKey('تركيب البوكس')],
      ['i1', contractorScopeKey('لحام البوكس')],
      ['c1', ''],
    ]);
    expect(result.total).toBe('100');
  });

  it('orders the prices of an item as numbers, not as text', () => {
    const result = compute([line({ unitPrice: '10' }), line({ unitPrice: '9.5' })]);
    expect(result.lines.map((l) => l.unitPrice)).toEqual(['9.5', '10']);
  });

  it('keeps every digit beyond what a float holds', () => {
    const result = compute([
      line({ open: '99999999999999.9999', unitPrice: '99999999999999.999999' }),
    ]);
    expect(result.total).toBe('9999999999999999989900000000.0000000001');
  });

  it('a line with nothing open, or of another site, is left out', () => {
    expect(compute([line({ open: '0' }), line({ siteId: 'B' })]).lines).toEqual([]);
  });

  it('assigns each line one place: Secondary → cabinet, General → main', () => {
    const result = compute(
      [
        line(),
        general(),
        // A cabinet symbol of the General is taken by its cabinet (client rule), shown in Main.
        general({ featureId: 'sym', featureType: 'cabinet', cabinetKey: '1-4' }),
      ],
      { mainElementFeatureIds: ['route', 'sym'] },
    );
    expect(result.detail.map((d) => [d.place, d.cabinetName, d.quantity])).toEqual([
      ['cabinet', '1-4', '1'],
      ['main', null, '2'],
    ]);
    expect(result.sources).toHaveLength(3);
    expect(result.total).toBe('30');
  });

  it('splits the detail by cabinet, supervisor id and price; it adds up to the lines', () => {
    const result = compute(
      [
        line({ cabinetKey: '1-10', open: '4' }),
        line({ supervisorId: 's2', supervisorName: 'Ahmed', open: '2' }),
        line({ open: '1' }),
        line({ open: '5' }),
        line({ open: '1', unitPrice: '11' }),
        line({ siteId: 'B', drawingId: 'secB', open: '7' }),
      ],
      {
        siteIds: ['B', 'A'],
        cabinets: [
          { siteId: 'B', cabinetName: '1-4' },
          { siteId: 'A', cabinetName: '1-10' },
          { siteId: 'A', cabinetName: ' 1 - 4' },
        ],
      },
    );
    expect(
      result.detail.map((d) => [
        d.siteName,
        d.cabinetName,
        d.unitPrice,
        d.supervisorId,
        d.quantity,
      ]),
    ).toEqual([
      ['Site A', ' 1 - 4', '10', 's1', '6'],
      ['Site A', ' 1 - 4', '10', 's2', '2'],
      ['Site A', ' 1 - 4', '11', 's1', '1'],
      ['Site A', '1-10', '10', 's1', '4'],
      ['Site B', '1-4', '10', 's1', '7'],
    ]);
    expect(() => assertContractorFiguresAddUp(result)).not.toThrow();
    expect(addExact(...result.detail.map((d) => d.lineTotal))).toBe(result.total);
    // Two people of the same name are two supervisors; a cabinet of two sites is written once.
    expect(result.supervisorNames).toEqual(['Ahmed', 'Ahmed']);
    expect(result.siteNames).toEqual(['Site A', 'Site B']);
    expect(result.cabinetNames).toEqual([' 1 - 4', '1-10']);
  });

  it('gives an item without a work type the type of its first line, once', () => {
    const result = compute([
      line({ workOrderItemId: 'old', workType: 'installation' }),
      line({ workOrderItemId: 'old', workType: 'civil', unitPrice: '11' }),
    ]);
    expect(result.lines.map((l) => l.workType)).toEqual(['installation', 'installation']);
  });

  it('never drops a line of an unknown item or site silently', () => {
    expect(() => compute([line({ workOrderItemId: 'ghost' })])).toThrow(/no item or site/);
  });

  it('warns about his work outside every zone of the picked sites', () => {
    const outside = line({ cabinetKey: null, featureId: 'out', featureType: 'route', open: '3' });
    const result = compute([line(), outside, { ...outside, updateId: 'x', siteId: 'B' }]);
    expect(result.checks.outsideZone).toEqual([
      { featureId: 'out', featureType: 'route', featureCode: null, siteId: 'A', accepted: '3' },
    ]);
    expect(result.sources).toHaveLength(1);
  });
});

describe('planning', () => {
  it('comes with a drawing that gives a line, in its own place', () => {
    const result = compute([line(), planning('secA', { open: '4', unitPrice: '50' })]);
    expect(result.lines.map((l) => l.workType)).toEqual(['civil', 'planning']);
    expect(result.detail[1]).toMatchObject({ place: 'planning', cabinetName: null, quantity: '4' });
    expect(result.total).toBe('210');
  });

  it('comes with a picked cabinet or Main element drawn there, with no other work', () => {
    expect(compute([planning('secA')]).lines).toHaveLength(1);
    expect(
      compute([planning('genA')], { cabinets: [], mainElementFeatureIds: ['route'] }).lines,
    ).toHaveLength(1);
  });

  it('stays out when its drawing is not covered', () => {
    // A cabinet pick covers its Secondary, not the General.
    expect(compute([planning('genA')]).lines).toEqual([]);
    // An element pick covers its General, not the Secondary.
    expect(
      compute([planning('secA')], { cabinets: [], mainElementFeatureIds: ['route'] }).lines,
    ).toEqual([]);
    // Planning of a picked drawing on a site not picked.
    expect(compute([planning('secB', { siteId: 'B' })]).lines).toEqual([]);
    // A pending-drawing planning row without its drawing is never taken.
    expect(compute([planning('secA', { planningDrawingId: null })]).lines).toEqual([]);
  });

  it('a line taken on the General by its cabinet covers the General planning', () => {
    const result = compute([
      general({ featureId: 'sym', featureType: 'cabinet', cabinetKey: '1-4' }),
      planning('genA'),
    ]);
    expect(result.lines.map((l) => l.workOrderItemId)).toEqual(['c1', 'plan']);
  });
});

describe('scope and status', () => {
  const targets = {
    siteIds: new Set(['A']),
    cabinetKeysBySite: new Map([['A', new Set(['1-4'])]]),
    generalSitesByFeature: new Map([['route', ['A']]]),
  };

  it('refuses what the work order does not have', () => {
    expect(contractorScopeRefusal(scope({ mainElementFeatureIds: ['route'] }), targets)).toBeNull();
    expect(contractorScopeRefusal(scope({ siteIds: ['Z'] }), targets)?.reason).toBe(
      'SITE_NOT_IN_WORK_ORDER',
    );
    expect(
      contractorScopeRefusal(scope({ cabinets: [{ siteId: 'A', cabinetName: '9' }] }), targets),
    ).toEqual({ reason: 'CABINET_NOT_FOUND', cabinets: [{ siteId: 'A', cabinetName: '9' }] });
    expect(
      contractorScopeRefusal(scope({ mainElementFeatureIds: ['ghost'] }), targets)?.reason,
    ).toBe('ELEMENT_NOT_FOUND');
  });

  it('finds the picks two drafts share', () => {
    expect(
      overlappingContractorPicks(
        scope({ mainElementFeatureIds: ['route', 'x'] }),
        scope({
          cabinets: [{ siteId: 'A', cabinetName: '1 - 4' }],
          mainElementFeatureIds: ['route'],
        }),
      ),
    ).toEqual({ cabinets: ['A:1-4'], mainElements: ['route'] });
    expect(
      overlappingContractorPicks(
        scope(),
        scope({ cabinets: [{ siteId: 'B', cabinetName: '1-4' }] }),
      ),
    ).toEqual({ cabinets: [], mainElements: [] });
  });

  it('drafts are edited and issued, issued ones are revised', () => {
    expect(contractorStatusRefusal('draft', 'editDraft')).toBeNull();
    expect(contractorStatusRefusal('draft', 'issue')).toBeNull();
    expect(contractorStatusRefusal('draft', 'revise')).toBe('NOT_ISSUED');
    expect(contractorStatusRefusal('issued', 'issue')).toBe('NOT_DRAFT');
    expect(contractorStatusRefusal('issued', 'editDraft')).toBe('NOT_DRAFT');
    expect(contractorStatusRefusal('issued', 'revise')).toBeNull();
  });
});

describe('contractorOpenFlags', () => {
  it('tells what each pick would open', () => {
    const open = contractorOpenFlags(
      [
        line({ workType: 'installation' }),
        general(),
        planning('genA'),
        planning('secB'),
        planning('x', { planningDrawingId: null }),
      ],
      DRAWN,
    );
    const none = { civilOpen: false, installationOpen: false, planningOpen: false };
    expect(open.cabinet('A', '1-4')).toEqual({ ...none, installationOpen: true });
    expect(open.cabinet('B', '1-4')).toEqual({ ...none, planningOpen: true });
    expect(open.cabinet('A', '9')).toEqual(none);
    expect(open.element('route')).toEqual({ ...none, civilOpen: true, planningOpen: true });
    expect(open.element('ghost')).toEqual(none);
  });
});

describe('assertContractorFiguresAddUp', () => {
  const good = () => compute([line({ open: '2' }), line({ unitPrice: '11' })]);

  it.each<[string, (f: ReturnType<typeof good>) => void]>([
    ['a wrong line total', (f) => Object.assign(f.lines[0] as object, { lineTotal: '21' })],
    ['a wrong detail total', (f) => Object.assign(f.detail[0] as object, { lineTotal: '21' })],
    ['a missing detail row', (f) => f.detail.pop()],
    [
      'a detail quantity that is not its line',
      (f) => Object.assign(f.detail[0] as object, { quantity: '3', lineTotal: '30' }),
    ],
    [
      'a detail row of no line',
      (f) => f.detail.push({ ...(f.detail[0] as ContractorDetailRow), workOrderItemId: 'zz' }),
    ],
    ['a wrong total', (f) => Object.assign(f, { total: '31.0001' })],
  ])('refuses %s', (_name, spoil) => {
    const figures = good();
    expect(() => assertContractorFiguresAddUp(figures)).not.toThrow();
    spoil(figures);
    expect(() => assertContractorFiguresAddUp(figures)).toThrow(/contractor certificate/);
  });

  it('adds up each scope of an item on its own row (ADR-093)', () => {
    // Two scopes of one item at one price: each row is its own detail, not the sum of both.
    const figures = compute([
      line({ scope: 'تركيب البوكس', open: '2' }),
      line({ scope: 'لحام البوكس', open: '1' }),
    ]);
    expect(figures.lines).toHaveLength(2);
    expect(() => assertContractorFiguresAddUp(figures)).not.toThrow();
    Object.assign(figures.detail[0] as object, { scope: 'لحام البوكس' });
    expect(() => assertContractorFiguresAddUp(figures)).toThrow(/is not its line/);
  });
});
