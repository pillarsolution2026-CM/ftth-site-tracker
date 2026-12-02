import type { CertificateLine, CertificateScope } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  applyClientApproval,
  computeCertificate,
  itemCap,
  outsideZone,
  overlappingPicks,
  partCovers,
  scopeRefusal,
  statusRefusal,
  type CandidateLine,
  type ItemFacts,
} from './certificate.js';

const SITE = '00000000-0000-4000-8000-0000000000a1';
const OTHER_SITE = '00000000-0000-4000-8000-0000000000a2';
const SEC = '00000000-0000-4000-8000-0000000000d1';
const GEN = '00000000-0000-4000-8000-0000000000d2';
const ROUTE = '00000000-0000-4000-8000-0000000000f1';
const ITEM = { civil: 'i-civil', inst: 'i-inst', plan: 'i-plan', other: 'i-other' };

let seq = 0;
function line(over: Partial<CandidateLine>): CandidateLine {
  seq += 1;
  return {
    updateId: `u-${seq}`,
    lineNo: 1,
    workOrderItemId: ITEM.civil,
    workType: 'civil',
    siteId: SITE,
    drawingId: SEC,
    drawingKind: 'secondary',
    planningDrawingId: null,
    featureId: `f-${seq}`,
    featureType: 'box',
    featureCode: null,
    cabinetKey: '1-4',
    open: '1',
    ...over,
  };
}

function item(id: string, over: Partial<ItemFacts> = {}): ItemFacts {
  const lineNo = Object.values(ITEM).indexOf(id) + 1;
  return {
    workOrderItemId: id,
    lineNo,
    code: id.toUpperCase(),
    description: id,
    unit: 'm',
    workType: id === ITEM.inst ? 'installation' : id === ITEM.plan ? 'planning' : 'civil',
    unitPrice: '2.5',
    workOrderQuantity: '100',
    invoiced: '0',
    clientCutOpen: '0',
    ...over,
  };
}

const ITEMS = [item(ITEM.civil), item(ITEM.inst), item(ITEM.plan)];

function scope(over: Partial<CertificateScope> = {}): CertificateScope {
  return { siteIds: [SITE], cabinets: [], mainElements: [], addClientCuts: [], ...over };
}

const cabinet = (part: 'civil' | 'installation' | 'both', cabinetName = '1-4') =>
  scope({ cabinets: [{ siteId: SITE, cabinetName, part }] });

describe('partCovers', () => {
  it('never takes planning and filters by part', () => {
    expect(partCovers('both', 'planning')).toBe(false);
    expect(partCovers('both', 'civil')).toBe(true);
    expect(partCovers('civil', 'installation')).toBe(false);
    expect(partCovers('installation', 'installation')).toBe(true);
  });
});

describe('computeCertificate', () => {
  it('takes the cabinet’s lines by name key and part, not other cabinets or sites', () => {
    const lines = [
      line({ open: '2', cabinetKey: '1-4' }),
      line({ open: '3', workType: 'installation', workOrderItemId: ITEM.inst }),
      line({ open: '5', cabinetKey: '1-5' }),
      line({ open: '7', siteId: OTHER_SITE }),
    ];
    const both = computeCertificate({ scope: cabinet('both', ' 1 - 4'), lines, items: ITEMS });
    expect(both.lines.map((l) => [l.workOrderItemId, l.quantity])).toEqual([
      [ITEM.civil, '2'],
      [ITEM.inst, '3'],
    ]);
    const civil = computeCertificate({ scope: cabinet('civil'), lines, items: ITEMS });
    expect(civil.lines.map((l) => l.workOrderItemId)).toEqual([ITEM.civil]);
    expect(civil.sources).toEqual([
      { updateId: lines[0]?.updateId, lineNo: 1, workOrderItemId: ITEM.civil, quantity: '2' },
    ]);
  });

  it('takes a main element of a General drawing only', () => {
    const lines = [
      line({ featureId: ROUTE, drawingId: GEN, drawingKind: 'general', cabinetKey: null }),
      line({ featureId: ROUTE, drawingKind: 'secondary', open: '9' }),
    ];
    const result = computeCertificate({
      scope: scope({ mainElements: [{ featureId: ROUTE, part: 'both' }] }),
      lines,
      items: ITEMS,
    });
    expect(result.lines.map((l) => l.quantity)).toEqual(['1']);
  });

  it('caps each item at the work order less invoiced and open cuts, in the given order', () => {
    const items = [
      item(ITEM.civil, { workOrderQuantity: '10', invoiced: '3', clientCutOpen: '1' }),
    ];
    const lines = [line({ open: '4' }), line({ open: '4' }), line({ open: '4' })];
    const result = computeCertificate({ scope: cabinet('both'), lines, items });
    expect(result.sources.map((s) => s.quantity)).toEqual(['4', '2']);
    expect(result.lines[0]).toMatchObject({ quantity: '6', lineTotal: '15' });
    expect(itemCap(item(ITEM.civil, { workOrderQuantity: '1', invoiced: '2' }))).toBe('0');
  });

  it('takes all open planning of a drawing that gave a line and reports drawings without', () => {
    const lines = [
      line({ open: '1' }),
      line({ featureId: ROUTE, drawingId: GEN, drawingKind: 'general', cabinetKey: null }),
      line({
        workType: 'planning',
        workOrderItemId: ITEM.plan,
        featureId: null,
        featureType: null,
        cabinetKey: null,
        planningDrawingId: SEC,
        open: '6',
      }),
      line({
        workType: 'planning',
        workOrderItemId: ITEM.plan,
        featureId: null,
        cabinetKey: null,
        planningDrawingId: 'not-in-certificate',
        open: '50',
      }),
    ];
    const result = computeCertificate({
      scope: scope({
        cabinets: [{ siteId: SITE, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: ROUTE, part: 'civil' }],
      }),
      lines,
      items: ITEMS,
    });
    expect(result.lines.map((l) => [l.workOrderItemId, l.quantity])).toEqual([
      [ITEM.civil, '2'],
      [ITEM.plan, '6'],
    ]);
    expect(result.checks.planningMissing).toEqual([
      { drawingId: GEN, siteId: SITE, kind: 'general' },
    ]);
  });

  it('adds back open cuts and refuses more than is open', () => {
    const items = [item(ITEM.civil, { clientCutOpen: '2.5' }), item(ITEM.inst)];
    const result = computeCertificate({
      scope: scope({
        addClientCuts: [
          { workOrderItemId: ITEM.civil, quantity: '2.50' },
          { workOrderItemId: ITEM.inst, quantity: '1' },
        ],
      }),
      lines: [],
      items,
    });
    expect(result.lines).toEqual([
      expect.objectContaining({ quantity: '2.5', addedBackCut: '2.5', lineTotal: '6.25' }),
    ]);
    expect(result.cutsNotAvailable).toEqual([
      { workOrderItemId: ITEM.inst, requested: '1', open: '0' },
    ]);
    expect(result.sources).toEqual([]);
  });

  it('compares the sum of the cuts of an item, and keeps them inside the work order', () => {
    const cuts = (...quantities: string[]) =>
      quantities.map((quantity) => ({ workOrderItemId: ITEM.civil, quantity }));
    const open = item(ITEM.civil, { clientCutOpen: '3' });
    const twice = computeCertificate({
      scope: scope({ addClientCuts: cuts('2', '2') }),
      lines: [],
      items: [open],
    });
    expect(twice.cutsNotAvailable).toEqual([
      { workOrderItemId: ITEM.civil, requested: '4', open: '3' },
    ]);
    const exact = computeCertificate({
      scope: scope({ addClientCuts: cuts('2', '1') }),
      lines: [],
      items: [open],
    });
    expect(exact.cutsNotAvailable).toEqual([]);
    expect(exact.lines[0]).toMatchObject({ quantity: '3', addedBackCut: '3' });
    // Work order 10, invoiced 8, cut 3 open: 2 are left for them (nothing for new work).
    const lowered = item(ITEM.civil, {
      workOrderQuantity: '10',
      invoiced: '8',
      clientCutOpen: '3',
    });
    const at = (quantity: string) =>
      computeCertificate({
        scope: { ...cabinet('both'), addClientCuts: cuts(quantity) },
        lines: [line({ open: '5' })],
        items: [lowered],
      });
    expect(at('2').cutsNotAvailable).toEqual([]);
    expect(at('2').lines[0]?.quantity).toBe('2');
    expect(at('2.0001').cutsNotAvailable).toEqual([
      { workOrderItemId: ITEM.civil, requested: '2.0001', open: '2' },
    ]);
    // What the certificate takes counts too: 10 − 4 − 5 taken leaves 1.
    const taking = computeCertificate({
      scope: { ...cabinet('both'), addClientCuts: cuts('1') },
      lines: [line({ open: '9' })],
      items: [item(ITEM.civil, { workOrderQuantity: '10', invoiced: '4', clientCutOpen: '1' })],
    });
    expect(taking.cutsNotAvailable).toEqual([]);
    expect(taking.lines[0]).toMatchObject({ quantity: '6', addedBackCut: '1' });
  });

  it('keeps every digit of quantity × price', () => {
    const items = [item(ITEM.civil, { unitPrice: '3.123456' })];
    const result = computeCertificate({
      scope: cabinet('both'),
      lines: [line({ open: '1.2345' })],
      items,
    });
    expect(result.lines[0]?.lineTotal).toBe('3.855906432');
  });

  it('uses the work type of the lines for an item without one, and skips unknown items', () => {
    const items = [item(ITEM.civil, { workType: null })];
    const result = computeCertificate({
      scope: cabinet('both'),
      lines: [line({ workType: 'installation' }), line({ workOrderItemId: 'unknown' })],
      items,
    });
    expect(result.lines.map((l) => [l.workOrderItemId, l.workType])).toEqual([
      [ITEM.civil, 'installation'],
    ]);
  });
});

describe('outsideZone', () => {
  it('lists Secondary elements without a cabinet that hold open work', () => {
    const lines = [
      line({ featureId: 'r1', featureType: 'route', cabinetKey: null, open: '2' }),
      line({ featureId: 'r1', featureType: 'route', cabinetKey: null, open: '0.5' }),
      line({ featureId: 'b1', featureType: 'box', cabinetKey: null, featureCode: 'x/1' }),
      line({ featureId: 'c1', featureType: 'cabinet', cabinetKey: null }),
      line({ featureId: 'g1', drawingKind: 'general', cabinetKey: null }),
      line({ featureId: 'p1', workType: 'planning', cabinetKey: null }),
      line({ featureId: 'o1', cabinetKey: null, siteId: OTHER_SITE }),
      line({ featureId: null, cabinetKey: null }),
      line({ featureId: 'in', cabinetKey: '1-4' }),
    ];
    expect(outsideZone([SITE], lines)).toEqual([
      { featureId: 'r1', featureType: 'route', featureCode: null, siteId: SITE, accepted: '2.5' },
      { featureId: 'b1', featureType: 'box', featureCode: 'x/1', siteId: SITE, accepted: '1' },
    ]);
  });
});

describe('overlappingPicks', () => {
  it('finds the same cabinet with overlapping parts, the same element and the same cut', () => {
    const mine = scope({
      cabinets: [
        { siteId: SITE, cabinetName: '1-4', part: 'civil' },
        { siteId: SITE, cabinetName: '1-5', part: 'civil' },
      ],
      mainElements: [{ featureId: ROUTE, part: 'installation' }],
      addClientCuts: [{ workOrderItemId: ITEM.civil, quantity: '1' }],
    });
    const theirs = scope({
      cabinets: [
        { siteId: SITE, cabinetName: '1 - 4', part: 'both' },
        { siteId: SITE, cabinetName: '1-5', part: 'installation' },
      ],
      mainElements: [{ featureId: ROUTE, part: 'installation' }],
      addClientCuts: [{ workOrderItemId: ITEM.civil, quantity: '2' }],
    });
    expect(overlappingPicks(mine, theirs)).toEqual({
      cabinets: [`${SITE}:1-4`],
      mainElements: [ROUTE],
      clientCuts: [ITEM.civil],
    });
    expect(overlappingPicks(mine, scope())).toEqual({
      cabinets: [],
      mainElements: [],
      clientCuts: [],
    });
  });
});

describe('scopeRefusal', () => {
  const targets = {
    siteIds: new Set([SITE, OTHER_SITE]),
    cabinetKeysBySite: new Map([[SITE, new Set(['1-4'])]]),
    generalSitesByFeature: new Map([[ROUTE, [OTHER_SITE]]]),
  };
  it('reports unknown sites, cabinets and elements in that order', () => {
    expect(scopeRefusal(scope({ siteIds: ['nope'] }), targets)).toEqual({
      reason: 'SITE_NOT_IN_WORK_ORDER',
      siteIds: ['nope'],
    });
    expect(scopeRefusal(cabinet('both', '9-9'), targets)).toEqual({
      reason: 'CABINET_NOT_FOUND',
      cabinets: [{ siteId: SITE, cabinetName: '9-9' }],
    });
    expect(
      scopeRefusal(scope({ mainElements: [{ featureId: ROUTE, part: 'both' }] }), targets),
    ).toEqual({ reason: 'ELEMENT_NOT_FOUND', featureIds: [ROUTE] });
    expect(
      scopeRefusal(
        scope({ siteIds: [OTHER_SITE], mainElements: [{ featureId: ROUTE, part: 'both' }] }),
        targets,
      ),
    ).toBeNull();
    expect(scopeRefusal(cabinet('civil', '1 - 4'), targets)).toBeNull();
  });
});

describe('applyClientApproval', () => {
  const lines: CertificateLine[] = [
    {
      workOrderItemId: ITEM.civil,
      code: 'C',
      description: 'c',
      unit: 'm',
      workType: 'civil',
      quantity: '10',
      addedBackCut: '0',
      unitPrice: '1',
      lineTotal: '10',
      clientQuantity: null,
      clientCut: null,
    },
    {
      workOrderItemId: ITEM.inst,
      code: 'I',
      description: 'i',
      unit: 'pcs',
      workType: 'installation',
      quantity: '2',
      addedBackCut: '0',
      unitPrice: '1',
      lineTotal: '2',
      clientQuantity: null,
      clientCut: null,
    },
  ];
  it('approves omitted lines in full and keeps the cut of the others', () => {
    const result = applyClientApproval(lines, [
      { workOrderItemId: ITEM.civil, clientQuantity: '7.250' },
    ]);
    expect(result).toMatchObject({
      ok: true,
      lines: [
        { clientQuantity: '7.25', clientCut: '2.75' },
        { clientQuantity: '2', clientCut: '0' },
      ],
    });
  });
  it('refuses more than the certificate and items it does not hold', () => {
    expect(
      applyClientApproval(lines, [{ workOrderItemId: ITEM.inst, clientQuantity: '3' }]),
    ).toEqual({ ok: false, reason: 'ABOVE', workOrderItemId: ITEM.inst });
    expect(applyClientApproval(lines, [{ workOrderItemId: 'x', clientQuantity: '0' }])).toEqual({
      ok: false,
      reason: 'ITEM_NOT_IN_CERTIFICATE',
      workOrderItemId: 'x',
    });
  });
});

describe('statusRefusal', () => {
  it('fits each action to the status', () => {
    expect(statusRefusal('draft', 'editDraft')).toBeNull();
    expect(statusRefusal('issued', 'editDraft')).toBe('NOT_DRAFT');
    expect(statusRefusal('issued', 'issue')).toBe('NOT_DRAFT');
    expect(statusRefusal('draft', 'revise')).toBe('NOT_ISSUED');
    expect(statusRefusal('issued', 'revise')).toBeNull();
    expect(statusRefusal('client_approved', 'revise')).toBe('FINAL');
    expect(statusRefusal('client_approved', 'approve')).toBe('FINAL');
    expect(statusRefusal('issued', 'approve')).toBeNull();
  });
});
