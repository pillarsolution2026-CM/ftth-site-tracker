import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  materialNameKey,
  type MaterialDetails,
  type MaterialKind,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  addToTotals,
  blowingQuantities,
  cableProblem,
  countedAfterSave,
  isEditable,
  isEmptyPlan,
  offeredMaterials,
  patchCordProblem,
  planReview,
  planSave,
  saveOwesCableCheck,
  type MaterialLine,
  type OfferedRow,
  type SavePlan,
  type WorkLine,
} from './installed-materials.js';
import { buildRows } from './materials-lists.js';

const NONE: MaterialDetails = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};

const line = (id: string, kind: MaterialKind, over: Partial<MaterialLine> = {}): MaterialLine => ({
  id,
  name: id,
  nameKey: id,
  unit: 'u',
  kind,
  specs: {},
  main: 'm',
  quantity: '10',
  details: NONE,
  status: 'pending',
  removed: false,
  versionNo: 1,
  decisionCount: 0,
  inCertificate: false,
  ...over,
});

const work = (main: string | null, over: Partial<WorkLine> = {}): WorkLine => ({
  main,
  quantity: '10',
  status: 'pending',
  ...over,
});

const list = (...names: string[]) =>
  buildRows(
    names.map((name) => ({ key: materialNameKey(name), name, unit: 'u' })),
    new Map(),
    null,
  );

const ABF = 'ABF 36';
const BUNDLE = 'HDPE Microduct Bundles (1x4Microduct 7\\3.5 mm)';
const SPLITTER = 'مقسم اشارة 1:4 فرعه';
const PLC = 'PLC splitter 1:4';
const CORD = 'باتش كورد 2 متر';

describe('offeredMaterials', () => {
  const rows = list(ABF, SPLITTER, PLC, CORD, 'unreadable thing');
  const names = (found: OfferedRow[]) => found.map((row) => row.name);

  it('follows the groups of the not-rejected work lines', () => {
    expect(names(offeredMaterials(rows, [work(BLOWING_MAIN_GROUP)], 'route'))).toEqual([ABF]);
    expect(
      offeredMaterials(rows, [work(BLOWING_MAIN_GROUP, { status: 'rejected' })], 'route'),
    ).toEqual([]);
    expect(offeredMaterials(rows, [work(null), work(BOX_MAIN_GROUP)], 'route')).toEqual([]);
  });

  it('asks a splitter and a patch cord for their place', () => {
    const splitters = [work('مقسم اشارة')];
    expect(names(offeredMaterials(rows, splitters, 'cabinet'))).toEqual([SPLITTER, CORD]);
    expect(names(offeredMaterials(rows, splitters, 'box'))).toEqual([PLC]);
    expect(offeredMaterials(rows, splitters, 'route')).toEqual([]);
    expect(offeredMaterials(rows, splitters, null)).toEqual([]);
  });

  it('offers a name read by the admin choice, in the group he chose', () => {
    const name = 'unreadable thing';
    const chosen = buildRows(
      [{ key: materialNameKey(name), name, unit: 'u' }],
      new Map([
        [
          materialNameKey(name),
          { version: 1, choice: { kind: 'other' as const, specs: {}, main: 'حفر' } },
        ],
      ]),
      null,
    );
    expect(names(offeredMaterials(chosen, [work('حفر')], 'route'))).toEqual([name]);
  });
});

describe('blowingQuantities', () => {
  it('takes the not-rejected blowing lines only, returned ones included', () => {
    expect(
      blowingQuantities([
        work(BLOWING_MAIN_GROUP, { quantity: '1.5' }),
        work(BLOWING_MAIN_GROUP, { quantity: '2', status: 'returned' }),
        work(BLOWING_MAIN_GROUP, { quantity: '4', status: 'rejected' }),
        work('حفر', { quantity: '8' }),
      ]),
    ).toEqual(['1.5', '2']);
  });
});

describe('planSave', () => {
  const offered = offeredMaterials(
    list(ABF, BUNDLE),
    [work(BLOWING_MAIN_GROUP), work('بنادل')],
    'route',
  );
  const planned = (
    lines: MaterialLine[],
    sent: Parameters<typeof planSave>[1],
    hasCabinet = false,
  ): SavePlan => {
    const result = planSave(lines, sent, offered, hasCabinet);
    if ('refusal' in result) throw new Error(result.refusal.reason);
    return result.plan;
  };
  const refusal = (
    lines: MaterialLine[],
    sent: Parameters<typeof planSave>[1],
    hasCabinet = false,
  ) => {
    const result = planSave(lines, sent, offered, hasCabinet);
    return 'refusal' in result ? result.refusal : null;
  };

  it('freezes a new line from the list, found by the name key', () => {
    const plan = planned([], [{ id: null, name: '  abf   36 ', quantity: '12.50', details: NONE }]);
    expect(plan.added).toEqual([
      {
        name: ABF,
        nameKey: materialNameKey(ABF),
        unit: 'u',
        kind: 'abf',
        specs: { cores: '36' },
        main: BLOWING_MAIN_GROUP,
        quantity: '12.50',
        details: NONE,
      },
    ]);
  });

  it('writes nothing for an unchanged pending line, whatever the form of its decimals', () => {
    const old = line('a', 'abf', {
      quantity: '10',
      details: { ...NONE, drumStart: '5', drumEnd: '15' },
    });
    const plan = planned(
      [old],
      [
        {
          id: 'a',
          name: 'ignored',
          quantity: '10.00',
          details: { ...NONE, drumStart: '5.0', drumEnd: '15' },
        },
      ],
    );
    expect(isEmptyPlan(plan)).toBe(true);
  });

  it('versions a changed line and a returned line sent back unchanged', () => {
    const plan = planned(
      [line('a', 'abf'), line('b', 'abf', { status: 'returned' })],
      [
        { id: 'a', name: ABF, quantity: '10', details: { ...NONE, drumStart: '0', drumEnd: '10' } },
        { id: 'b', name: ABF, quantity: '10', details: NONE },
      ],
    );
    expect(plan.changed.map((c) => c.line.id)).toEqual(['a', 'b']);
  });

  it.each([
    ['bundleNo', { bundleNo: 4 }],
    ['tubeColour', { tubeColour: 'red' }],
    ['address', { address: 'x' }],
    ['drum', { drumStart: '0', drumEnd: '10' }],
  ])('sees a change of %s', (_name, details) => {
    const old = line('a', 'bundle', { details: { ...NONE, bundleNo: 1 } });
    const result = planSave(
      [old],
      [{ id: 'a', name: BUNDLE, quantity: '10', details: { ...old.details, ...details } }],
      offered,
      true,
    );
    // Either a version or a refusal of a detail that does not fit; never «nothing changed».
    expect('refusal' in result ? result.refusal.reason : result.plan.changed.length).not.toBe(0);
  });

  it('removes the editable lines left out and keeps the decided ones', () => {
    const lines = [
      line('p', 'abf'),
      line('r', 'abf', { status: 'returned' }),
      line('a', 'abf', { status: 'approved' }),
      line('x', 'abf', { status: 'rejected' }),
      line('g', 'abf', { removed: true }),
    ];
    expect(planned(lines, []).removed.map((l) => l.id)).toEqual(['p', 'r']);
    expect(lines.map(isEditable)).toEqual([true, true, false, false, false]);
  });

  it('refuses ids that are not editable lines', () => {
    const lines = [
      line('a', 'abf', { status: 'approved' }),
      line('x', 'abf', { status: 'rejected' }),
      line('g', 'abf', { removed: true }),
    ];
    for (const id of ['a', 'x', 'g', 'foreign']) {
      expect(refusal(lines, [{ id, name: ABF, quantity: '1', details: NONE }])).toEqual({
        reason: 'LINE_LOCKED',
        details: { index: 0, id },
      });
    }
  });

  it('refuses a name that is not offered', () => {
    expect(refusal([], [{ id: null, name: 'ODF 36', quantity: '1', details: NONE }])).toMatchObject(
      { reason: 'MATERIAL_NOT_OFFERED', details: { name: 'ODF 36' } },
    );
  });

  it('checks the details with the index of the request', () => {
    const ok = { id: null, name: ABF, quantity: '1', details: NONE };
    const bundle = { id: null, name: BUNDLE, quantity: '1', details: NONE };
    expect(refusal([], [ok, bundle])).toBeNull();
    expect(refusal([], [ok, bundle], true)).toEqual({
      reason: 'DETAIL_INVALID',
      details: { index: 1, key: 'bundleNo', problem: 'required' },
    });
    expect(refusal([], [{ ...ok, details: { ...NONE, address: 'x' } }])).toMatchObject({
      details: { index: 0, key: 'address', problem: 'not_allowed' },
    });
  });

  it('checks the drum difference both ways', () => {
    const sent = (drumStart: string, drumEnd: string) => [
      { id: null, name: ABF, quantity: '10.5', details: { ...NONE, drumStart, drumEnd } },
    ];
    expect(refusal([], sent('100', '110.5'))).toBeNull();
    expect(refusal([], sent('110.5', '100'))).toBeNull();
    expect(refusal([], sent('100', '110'))).toEqual({
      reason: 'DRUM_MISMATCH',
      details: { index: 0, drumLength: '10', quantity: '10.5' },
    });
  });
});

describe('checks after the save', () => {
  it('counts approved and new lines, not removed or rejected ones', () => {
    const changed = line('c', 'abf', { quantity: '1' });
    const removed = line('d', 'abf', { quantity: '100' });
    const counted = countedAfterSave(
      [
        line('a', 'abf', { status: 'approved', quantity: '2' }),
        line('x', 'abf', { status: 'rejected', quantity: '50' }),
        line('g', 'abf', { removed: true, quantity: '50' }),
        changed,
        removed,
      ],
      {
        added: [{ ...line('n', 'abf'), quantity: '4' }],
        changed: [{ line: changed, quantity: '3', details: NONE }],
        removed: [removed],
      },
    );
    expect(counted.map((l) => l.quantity)).toEqual(['2', '3', '4']);
    expect(cableProblem(counted, [work(BLOWING_MAIN_GROUP, { quantity: '9' })])).toBeNull();
    expect(cableProblem(counted, [work(BLOWING_MAIN_GROUP, { quantity: '9.0001' })])).toEqual({
      reason: 'CABLE_MISMATCH',
      details: { materials: '9', works: '9.0001' },
    });
    expect(cableProblem([], [work(BLOWING_MAIN_GROUP)])).toBeNull();
  });

  const cord = line('cord', 'patch_cord');
  const touch = (over: Partial<SavePlan>): SavePlan => ({
    added: [],
    changed: [],
    removed: [],
    ...over,
  });
  const totals = (recorded: string) => ({ splitters: '2', boxes: 3, recorded });

  it('adds the lines of the update to the totals of the others', () => {
    expect(
      addToTotals({ splitters: '1', boxes: 3, recorded: '4' }, [
        { kind: 'cabinet_splitter', quantity: '2' },
        { kind: 'patch_cord', quantity: '1.5' },
        { kind: 'rack', quantity: '9' },
      ]),
    ).toEqual({ splitters: '3', boxes: 3, recorded: '5.5' });
  });

  it('refuses below the minimum only when a patch cord line is touched and some are left', () => {
    const below = { reason: 'PATCH_CORDS_BELOW_MIN', details: { minimum: '5', recorded: '4' } };
    expect(patchCordProblem(touch({ added: [cord] }), totals('4'))).toEqual(below);
    expect(patchCordProblem(touch({ removed: [cord] }), totals('4'))).toEqual(below);
    expect(
      patchCordProblem(
        touch({ changed: [{ line: cord, quantity: '4', details: NONE }] }),
        totals('4'),
      ),
    ).toEqual(below);
    expect(patchCordProblem(touch({ added: [cord] }), totals('5'))).toBeNull();
    expect(patchCordProblem(touch({ added: [cord] }), totals('6'))).toBeNull();
    expect(patchCordProblem(touch({ removed: [cord] }), totals('0'))).toBeNull();
    expect(
      patchCordProblem(touch({ added: [line('s', 'cabinet_splitter')] }), totals('4')),
    ).toBeNull();
  });
});

describe('planReview', () => {
  const abf = line('abf', 'abf');
  const box = line('box', 'box');
  const decide = (id: string, decision: 'approve' | 'reject' | 'return', reason?: string) => ({
    id,
    decision,
    reason: reason ?? null,
  });
  const reasonOf = (
    lines: MaterialLine[],
    decisions: Parameters<typeof planReview>[1],
    works: WorkLine[] = [],
  ) => {
    const result = planReview(lines, decisions, works);
    return 'refusal' in result ? result.refusal.reason : null;
  };

  it('refuses a removed line and an id of another update', () => {
    expect(reasonOf([{ ...box, removed: true }], [decide('box', 'approve')])).toBe('LINE_LOCKED');
    expect(reasonOf([box], [decide('other', 'approve')])).toBe('LINE_LOCKED');
  });

  it('refuses the same decision and a change without a reason', () => {
    const approved = { ...box, status: 'approved' as const };
    expect(reasonOf([approved], [decide('box', 'approve')])).toBe('SAME_DECISION');
    const rejected = { ...box, status: 'rejected' as const };
    expect(reasonOf([rejected], [decide('box', 'approve')])).toBe('REASON_REQUIRED');
    expect(reasonOf([rejected], [decide('box', 'approve', 'r')])).toBeNull();
    expect(reasonOf([box], [decide('box', 'approve')])).toBeNull();
  });

  it('locks a line in a client certificate before the content of the decision (part 7-C)', () => {
    const locked = { ...box, status: 'approved' as const, inCertificate: true };
    for (const decision of [decide('box', 'approve'), decide('box', 'return', 'r')]) {
      expect(reasonOf([locked], [decision])).toBe('LINE_IN_CERTIFICATE');
    }
    expect(reasonOf([{ ...locked, removed: true }], [decide('box', 'return', 'r')])).toBe(
      'LINE_LOCKED',
    );
  });

  it('refuses approving a drum that does not match', () => {
    const bad = { ...abf, details: { ...NONE, drumStart: '0', drumEnd: '9' } };
    expect(reasonOf([bad], [decide('abf', 'approve')])).toBe('DRUM_MISMATCH');
    expect(reasonOf([bad], [decide('abf', 'reject', 'r')])).toBeNull();
  });

  it('refuses approving a blown cable while the totals differ, as they are after the request', () => {
    const works = [work(BLOWING_MAIN_GROUP, { quantity: '10' })];
    const second = line('second', 'abf', { quantity: '3' });
    expect(reasonOf([abf], [decide('abf', 'approve')], works)).toBeNull();
    expect(reasonOf([abf, second], [decide('abf', 'approve')], works)).toBe('CABLE_MISMATCH');
    // The other cable is rejected in the same request.
    expect(
      reasonOf([abf, second], [decide('abf', 'approve'), decide('second', 'reject', 'r')], works),
    ).toBeNull();
    // Only approving a blown cable is checked.
    expect(reasonOf([abf, second, box], [decide('box', 'approve')], works)).toBeNull();
    expect(reasonOf([abf, second], [decide('abf', 'return', 'r')], works)).toBeNull();
    // A removed cable does not count.
    expect(
      reasonOf([abf, { ...second, removed: true }], [decide('abf', 'approve')], works),
    ).toBeNull();
  });
});

describe('saveOwesCableCheck', () => {
  const plan: SavePlan = { added: [], changed: [], removed: [] };
  const cable = (status: MaterialLine['status']): MaterialLine => ({
    id: 'a',
    name: 'ABF 4',
    nameKey: 'abf 4',
    unit: 'متر',
    kind: 'abf',
    specs: { cores: '4' },
    main: 'أعمال الدفع الهوائي',
    quantity: '10',
    details: { drumStart: null, drumEnd: null, bundleNo: null, tubeColour: null, address: null },
    status,
    removed: false,
    versionNo: 1,
    decisionCount: 0,
    inCertificate: false,
  });
  it('is owed while a blown cable can still be corrected, or when one is added', () => {
    expect(saveOwesCableCheck([cable('pending')], plan)).toBe(true);
    expect(saveOwesCableCheck([cable('returned')], plan)).toBe(true);
    expect(saveOwesCableCheck([cable('approved')], plan)).toBe(false);
    const { name, nameKey, unit, kind, specs, main, quantity, details } = cable('pending');
    const added = [{ name, nameKey, unit, kind, specs, main, quantity, details }];
    expect(saveOwesCableCheck([cable('approved')], { ...plan, added })).toBe(true);
  });
});
