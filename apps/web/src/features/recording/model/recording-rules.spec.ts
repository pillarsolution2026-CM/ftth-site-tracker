import { describe, expect, it } from 'vitest';
import { RecordUpdateOpSchema } from '@ftth/shared';
import {
  BOX,
  BOX_MATERIAL,
  BOX_RISER,
  CL_BOX_INSTALL,
  CL_BOX_SPLICE,
  CONTRACTOR_LINE,
  FIX,
  ITEM_BOX,
  makeBoxBundle,
  ITEM_BLOW,
  ITEM_DIG,
  ITEM_PIPE,
  must,
  ROUTE,
  makeBundle,
} from '../testing/fixtures';
import { drawingLabelless } from './test-helpers';
import { mapFeatures } from './map-model';
import { parseQuantity, leftOf } from './quantity';
import {
  addLine,
  chooseFeature,
  lineKeyOf,
  choosePlanning,
  emptyDraft,
  nextPerformer,
  patchLine,
  performersOf,
  resolveLine,
  setPerformer,
  setWorkDate,
  chooseWorkType,
} from './recording-draft';
import { setCommonPart } from './part-draft';
import {
  buildRecordOp,
  computeWarnings,
  contractorOverruns,
  recordingProblems,
  rowNeedsBox,
  rowRecordsPorts,
  unsyncedTotals,
} from './recording-rules';
import type { OutboxEntry } from './outbox';

const bundle = makeBundle();
const route = must(mapFeatures(bundle.features, [])[0]);
const cabinet = must(mapFeatures(bundle.features, [])[1]);
const item = (id: string) => {
  const found = bundle.catalog.find((c) => c.id === id);
  if (!found) throw new Error('fixture');
  return found;
};

function draftWith(...lines: Parameters<typeof patchLine>[2][]) {
  // A route's lines say which part of it they were done on (ADR-097): the whole route here.
  let d = setCommonPart(
    chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R-100' }), 'civil'),
    { kind: 'whole' },
  );
  d = addLine(d, item(ITEM_PIPE), { kind: 'self' });
  lines.forEach((patch) => (d = patchLine(d, `${ITEM_PIPE}:self`, patch)));
  return d;
}

describe('quantities are exact text', () => {
  it('accepts Arabic digits and commas, up to 4 decimals, above zero', () => {
    expect(parseQuantity('١٢٫٥')).toBe('12.5');
    expect(parseQuantity('3,25')).toBe('3.25');
    expect(parseQuantity('3،25')).toBe('3.25');
    expect(parseQuantity('.5')).toBe('0.5');
    expect(parseQuantity('0.0001')).toBe('0.0001');
    expect(parseQuantity('0.00001')).toBeNull();
    expect(parseQuantity('0')).toBeNull();
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('-1')).toBeNull();
  });

  it('never goes through a float', () => {
    expect(parseQuantity('0.1')).toBe('0.1');
    expect(leftOf('0.3', '0.1', '0.2')).toBe('0');
    expect(leftOf('100', '90')).toBe('10');
    expect(leftOf('10', '20')).toBe('0');
  });
});

describe('the draft', () => {
  it('splits a line over performers, one row per performer', () => {
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R' }), 'civil');
    const pipe = item(ITEM_PIPE);
    // The fixture's contractor does a part of the line, so the own crew names it (ADR-083).
    const own = { kind: 'self', scope: 'North part' } as const;
    expect(performersOf(pipe, '2026-12-01')).toHaveLength(2);
    d = addLine(d, pipe, own);
    const second = nextPerformer(d, pipe, '2026-12-01');
    expect(second).toEqual({ kind: 'contractor', contractorLineId: CONTRACTOR_LINE });
    d = addLine(d, pipe, second ?? own);
    expect(d.lines).toHaveLength(2);
    expect(nextPerformer(d, pipe, '2026-12-01')).toBeNull();
    // The same performer twice is refused.
    expect(setPerformer(d, d.lines[1]?.key ?? '', own)).toBe(d);
  });

  it('offers the own crew once per part on a line split by scope (ADR-083)', () => {
    const pipe = item(ITEM_PIPE);
    const first = pipe.contractors[0];
    if (!first) throw new Error('fixture');
    const split = {
      ...pipe,
      contractors: [
        { ...first, scope: 'تركيب' },
        { ...first, contractorLineId: `${first.contractorLineId}-2`, scope: 'لحام' },
      ],
    };
    const offered = performersOf(split, '2026-12-01');
    expect(offered.slice(0, 2)).toEqual([
      { kind: 'self', scope: 'تركيب' },
      { kind: 'self', scope: 'لحام' },
    ]);
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R' }), 'civil');
    d = addLine(d, split, nextPerformer(d, split, '2026-12-01') ?? { kind: 'self' });
    expect(nextPerformer(d, split, '2026-12-01')).toEqual({ kind: 'self', scope: 'لحام' });
  });

  it('does not offer a contractor before his registration day', () => {
    const pipe = item(ITEM_PIPE);
    expect(performersOf(pipe, '2026-11-09')).toEqual([{ kind: 'self', scope: 'North part' }]);
    expect(performersOf(pipe, '2026-11-10')).toHaveLength(2);
  });

  it('drops lines of contractors not registered on a new date and counts them', () => {
    const pipe = item(ITEM_PIPE);
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R' }), 'civil');
    d = addLine(d, pipe, { kind: 'self' });
    d = addLine(d, pipe, { kind: 'contractor', contractorLineId: CONTRACTOR_LINE });
    const out = setWorkDate(d, '2026-11-05', '2026-12-01', bundle.catalog);
    expect(out.dropped).toBe(1);
    expect(out.draft.lines).toHaveLength(1);
    expect(out.draft.workDate).toBe('2026-11-05');
  });

  it('brings a future date back to today', () => {
    const out = setWorkDate(emptyDraft(), '2027-01-01', '2026-12-01', bundle.catalog);
    expect(out.draft.workDate).toBeNull();
  });

  it('takes the quantity of a dimensioned line from length × width × depth', () => {
    const dig = item(ITEM_DIG);
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R' }), 'civil');
    d = addLine(d, dig, { kind: 'self' });
    const key = `${ITEM_DIG}:self`;
    d = patchLine(d, key, { dimensions: { lengthM: '10', widthM: '0,35', depthM: '٠٫٩' } });
    expect(resolveLine(must(d.lines[0]), dig)).toMatchObject({ quantity: '3.15' });
    d = patchLine(d, key, { dimensions: { lengthM: '10', widthM: '', depthM: '1' } });
    expect(resolveLine(must(d.lines[0]), dig).quantity).toBeNull();
  });

  it('starts planning with the planning activity and no element', () => {
    const d = choosePlanning(emptyDraft());
    expect(d.target).toEqual({ kind: 'planning' });
    expect(d.workType).toBe('planning');
  });
});

describe('contractor quantity left', () => {
  const contractorDraft = (quantity: string) => {
    let d = draftWith();
    d = addLine(d, item(ITEM_PIPE), { kind: 'contractor', contractorLineId: CONTRACTOR_LINE });
    return patchLine(d, `${ITEM_PIPE}:${CONTRACTOR_LINE}`, { quantity });
  };

  it('blocks above what is left (quantity minus recorded)', () => {
    expect(contractorOverruns(contractorDraft('10'), bundle.catalog, {})).toHaveLength(0);
    expect(contractorOverruns(contractorDraft('10.0001'), bundle.catalog, {})).toHaveLength(1);
  });

  it('subtracts the unfinished entries not yet applied', () => {
    const entry = (applied: boolean): OutboxEntry => ({
      id: 'x',
      userId: 'u',
      projectId: 'p',
      deviceId: 'd',
      op: RecordUpdateOpSchema.parse({
        kind: 'execution_update.record',
        clientOpId: '0b8fad5b-d9cb-469f-a165-000000000001',
        capturedAt: '2026-12-01T08:30:00.000Z',
        payload: {
          featureId: ROUTE,
          drawingId: null,
          designRevisionId: '4f8fad5b-d9cb-469f-a165-70867728950a',
          workType: 'civil',
          lines: [
            {
              workOrderItemId: ITEM_PIPE,
              quantity: '4',
              role: 'work',
              performer: { kind: 'contractor', contractorLineId: CONTRACTOR_LINE },
            },
          ],
          label: null,
          note: null,
          gps: null,
          photos: [
            {
              photoId: '0b8fad5b-d9cb-469f-a165-000000000002',
              requirementKey: 'general',
              sha256: 'a'.repeat(64),
              sizeBytes: 8,
              contentType: 'image/jpeg',
              takenAt: '2026-12-01T08:30:00.000Z',
              gps: null,
            },
          ],
          acknowledgedWarnings: [],
          workDate: '2026-12-01',
        },
      }),
      photos: [],
      applied,
      updateId: null,
      createdAt: '2026-12-01T08:30:00.000Z',
      summary: { elementLabel: null, workType: 'civil', lineCount: 1 },
      attempts: 0,
      drawingId: null,
      refused: null,
      lastError: null,
    });
    const unsynced = unsyncedTotals([entry(false), entry(true)], bundle.serverTime);
    expect(unsynced.byContractorLine[CONTRACTOR_LINE]).toBe('4');
    expect(unsynced.byItem[ITEM_PIPE]).toBe('4');
    expect(
      contractorOverruns(contractorDraft('7'), bundle.catalog, unsynced.byContractorLine),
    ).toHaveLength(1);
    expect(
      contractorOverruns(contractorDraft('6'), bundle.catalog, unsynced.byContractorLine),
    ).toHaveLength(0);
    // An entry from before the bundle is already counted by the server.
    expect(unsyncedTotals([entry(false)], '2026-12-01T09:00:00.000Z').byItem).toEqual({});
  });
});

describe('warnings', () => {
  const ctx = (gps: typeof FIX | null, feature = cabinet) => ({
    bundle,
    feature,
    gps,
    unsyncedByItem: {},
  });

  it('GPS_UNAVAILABLE without a fix', () => {
    expect(computeWarnings(emptyDraft(), ctx(null)).warnings).toContain('GPS_UNAVAILABLE');
  });

  it('GPS_FAR when the fix is farther than the setting, in project metres', () => {
    const far = computeWarnings(emptyDraft(), ctx(FIX));
    expect(far.gpsDistanceM).toBeGreaterThan(50);
    expect(far.warnings).toEqual(['GPS_FAR']);
  });

  it('ITEM_OVERRUN is a warning when the work order quantity would be passed', () => {
    const d = patchLine(
      addLine(draftWith(), item(ITEM_BLOW), { kind: 'self' }),
      `${ITEM_BLOW}:self`,
      {
        quantity: '60',
      },
    );
    expect(computeWarnings(d, ctx(null)).overrunItemIds).toEqual([ITEM_BLOW]);
    expect(computeWarnings(d, ctx(null)).warnings).toContain('ITEM_OVERRUN');
  });
});

describe('what blocks saving', () => {
  const base = {
    bundle,
    feature: route,
    today: '2026-12-01',
    unsyncedByContractorLine: {},
    photoCount: 1,
    photosMissing: 0,
  };
  const codes = (d: ReturnType<typeof draftWith>, patch = {}) =>
    recordingProblems(d, { ...base, ...patch }).map((p) => p.code);

  it('needs an element, an activity, a line, a quantity', () => {
    expect(codes(emptyDraft())).toEqual(['NO_TARGET', 'NO_ACTIVITY', 'NO_LINES']);
    expect(codes(draftWith())).toEqual(['QUANTITY_INVALID']);
    expect(codes(draftWith({ quantity: '5' }))).toEqual([]);
  });

  it('needs the photos', () => {
    expect(codes(draftWith({ quantity: '5' }), { photosMissing: 1 })).toEqual(['PHOTOS_MISSING']);
  });

  it('blocks a materials problem found by the shared check (cable vs blowing quantity)', () => {
    const blow = setCommonPart(
      chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R' }), 'civil'),
      { kind: 'whole' },
    );
    let d = addLine(blow, item(ITEM_BLOW), { kind: 'self' });
    const key = `${ITEM_BLOW}:self`;
    const offered = bundle.materials?.[0];
    const material = {
      key: 'new-1',
      id: null,
      name: offered?.name ?? '',
      unit: 'm',
      kind: 'abf' as const,
      main: offered?.state.main ?? '',
      quantity: '90',
      drumStart: '',
      drumEnd: '',
      bundleNo: '',
      tubeColour: '',
      address: '',
    };
    d = patchLine(d, key, { quantity: '100', materials: [material] });
    expect(codes(d)).toEqual(['MATERIALS']);
    d = patchLine(d, key, { materials: [{ ...material, quantity: '100' }] });
    expect(codes(d)).toEqual([]);
  });
});

describe('a box is not saved without its box material (ADR-084)', () => {
  const boxBundle = makeBoxBundle();
  const box = must(mapFeatures(boxBundle.features, []).find((f) => f.id === BOX));
  const boxItem = must(boxBundle.catalog.find((c) => c.id === ITEM_BOX));
  const material = (name: string, kind: 'box' | 'box_riser') => ({
    key: `new-${kind}`,
    id: null,
    name,
    unit: 'عدد',
    kind,
    main: boxItem.group?.main ?? '',
    quantity: '1',
    drumStart: '',
    drumEnd: '',
    bundleNo: kind === 'box' ? '1' : '',
    tubeColour: kind === 'box' ? 'أزرق' : '',
    address: '',
  });
  const install = { kind: 'contractor' as const, contractorLineId: CL_BOX_INSTALL };
  const splice = { kind: 'contractor' as const, contractorLineId: CL_BOX_SPLICE };
  const onBox = (performer: typeof install) => {
    const d = chooseWorkType(
      chooseFeature(emptyDraft(), { id: BOX, code: '1-4/1' }),
      'installation',
    );
    return { draft: addLine(d, boxItem, performer), key: lineKeyOf(ITEM_BOX, performer) };
  };
  const codes = (draft: ReturnType<typeof emptyDraft>) =>
    recordingProblems(draft, {
      bundle: boxBundle,
      feature: box,
      today: '2026-12-01',
      unsyncedByContractorLine: {},
      photoCount: 1,
      photosMissing: 0,
    }).map((p) => p.code);

  it('blocks the part «تركيب البوكس» until a box material is under it', () => {
    const start = onBox(install);
    const { key } = start;
    let draft = patchLine(start.draft, key, { quantity: '1' });
    expect(codes(draft)).toEqual(['MATERIALS']);
    draft = patchLine(draft, key, { materials: [material(BOX_RISER, 'box_riser')] });
    expect(codes(draft)).toEqual(['MATERIALS']);
    draft = patchLine(draft, key, {
      materials: [material(BOX_RISER, 'box_riser'), material(BOX_MATERIAL, 'box')],
    });
    expect(codes(draft)).toEqual([]);
  });

  it('asks nothing of the other parts', () => {
    const { draft, key } = onBox(splice);
    expect(codes(patchLine(draft, key, { quantity: '1' }))).toEqual([]);
  });

  it('reads the part of the row: contractor line or own crew', () => {
    expect(rowNeedsBox({ performer: install }, boxItem, 'box', boxBundle.materials ?? [])).toBe(
      true,
    );
    expect(rowNeedsBox({ performer: splice }, boxItem, 'box', boxBundle.materials ?? [])).toBe(
      false,
    );
    const self = (scope: string) => ({ performer: { kind: 'self' as const, scope } });
    expect(rowNeedsBox(self('تركيب البوكس'), boxItem, 'box', boxBundle.materials ?? [])).toBe(true);
    expect(rowNeedsBox(self('لحام البوكس'), boxItem, 'box', boxBundle.materials ?? [])).toBe(false);
    // On a «التخطيط» update, another element, or with no box in the list: nothing.
    expect(rowNeedsBox({ performer: install }, boxItem, null, boxBundle.materials ?? [])).toBe(
      false,
    );
    expect(rowNeedsBox({ performer: install }, boxItem, 'cabinet', boxBundle.materials ?? [])).toBe(
      false,
    );
    const noBox = (boxBundle.materials ?? []).filter((m) => m.state.kind !== 'box');
    expect(rowNeedsBox({ performer: install }, boxItem, 'box', noBox)).toBe(false);
  });
});

describe('the box ports in the cabinet (ADR-085)', () => {
  const boxBundle = makeBoxBundle();
  const box = must(mapFeatures(boxBundle.features, []).find((f) => f.id === BOX));
  const boxItem = must(boxBundle.catalog.find((c) => c.id === ITEM_BOX));
  const install = { kind: 'contractor' as const, contractorLineId: CL_BOX_INSTALL };
  const splice = { kind: 'contractor' as const, contractorLineId: CL_BOX_SPLICE };
  const self = (scope: string | null) => ({
    performer: scope === null ? { kind: 'self' as const } : { kind: 'self' as const, scope },
  });
  const spliced = () => {
    const d = chooseWorkType(
      chooseFeature(emptyDraft(), { id: BOX, code: '1-4/1' }),
      'installation',
    );
    const key = lineKeyOf(ITEM_BOX, splice);
    return { draft: patchLine(addLine(d, boxItem, splice), key, { quantity: '1' }), key };
  };
  const problems = (draft: ReturnType<typeof emptyDraft>) =>
    recordingProblems(draft, {
      bundle: boxBundle,
      feature: box,
      today: '2026-12-01',
      unsyncedByContractorLine: {},
      photoCount: 1,
      photosMissing: 0,
    });
  const ports = (odf: string, cassette: string, from: string, to: string) => ({
    odf,
    cassette,
    from,
    to,
  });

  it('shows only under the box line given whole or its part «لحام البوكس»', () => {
    expect(rowRecordsPorts({ performer: splice }, boxItem, 'box')).toBe(true);
    expect(rowRecordsPorts(self('لحام البوكس'), boxItem, 'box')).toBe(true);
    expect(rowRecordsPorts(self(null), boxItem, 'box')).toBe(true);
    expect(rowRecordsPorts({ performer: install }, boxItem, 'box')).toBe(false);
    expect(rowRecordsPorts(self('تركيب البوكس'), boxItem, 'box')).toBe(false);
    expect(rowRecordsPorts(self('تركيب الخوصة'), boxItem, 'box')).toBe(false);
    // Never on a «التخطيط» update, another element or another line.
    expect(rowRecordsPorts({ performer: splice }, boxItem, null)).toBe(false);
    expect(rowRecordsPorts({ performer: splice }, boxItem, 'cabinet')).toBe(false);
    expect(rowRecordsPorts({ performer: { kind: 'self' } }, item(ITEM_PIPE), 'box')).toBe(false);
  });

  it('is optional, and a wrong row blocks the save at its line', () => {
    const { draft, key } = spliced();
    expect(problems(draft)).toEqual([]);
    const wrong = patchLine(draft, key, { odfPorts: [ports('2', '1', '9', '4')] });
    expect(problems(wrong)).toEqual([{ code: 'ODF_PORTS', lineKey: key }]);
    const half = patchLine(draft, key, { odfPorts: [ports('2', '1', '1', '')] });
    expect(problems(half).map((p) => p.code)).toEqual(['ODF_PORTS']);
    const blank = patchLine(draft, key, { odfPorts: [ports('', '', '', '')] });
    expect(problems(blank)).toEqual([]);
  });

  it('sends the ports typed with the line, Arabic digits read', () => {
    const { draft, key } = spliced();
    const typed = patchLine(draft, key, {
      odfPorts: [ports('٢', '٣', '١', '٤'), ports('', '', '', ''), ports('2', '4', '5', '5')],
    });
    const op = buildRecordOp({
      draft: typed,
      bundle: boxBundle,
      drawingId: drawingLabelless,
      feature: box,
      photos: [
        {
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: 8,
          takenAt: '2026-12-01T08:59:00.000Z',
          gps: null,
        },
      ],
      gps: FIX,
      clientOpId: '0b8fad5b-d9cb-469f-a165-000000000090',
      capturedAt: new Date('2026-12-01T09:00:00.000Z'),
      warnings: [],
      newId: () => '0b8fad5b-d9cb-469f-a165-000000000091',
    });
    expect(op.payload.lines[0]?.odfPorts).toEqual([
      { odf: 2, cassette: 3, from: 1, to: 4 },
      { odf: 2, cassette: 4, from: 5, to: 5 },
    ]);
    const none = buildRecordOp({
      draft,
      bundle: boxBundle,
      drawingId: drawingLabelless,
      feature: box,
      photos: [
        {
          requirementKey: 'general',
          sha256: 'a'.repeat(64),
          sizeBytes: 8,
          takenAt: '2026-12-01T08:59:00.000Z',
          gps: null,
        },
      ],
      gps: FIX,
      clientOpId: '0b8fad5b-d9cb-469f-a165-000000000092',
      capturedAt: new Date('2026-12-01T09:00:00.000Z'),
      warnings: [],
      newId: () => '0b8fad5b-d9cb-469f-a165-000000000093',
    });
    expect(none.payload.lines[0]).not.toHaveProperty('odfPorts');
  });
});

let nextId = 100;

describe('the operation', () => {
  const input = (draft: ReturnType<typeof draftWith>, feature = route) => ({
    draft,
    bundle,
    drawingId: drawingLabelless,
    feature: feature ?? null,
    photos: [
      {
        requirementKey: 'general',
        sha256: 'a'.repeat(64),
        sizeBytes: 8,
        takenAt: '2026-12-01T08:59:00.000Z',
        gps: null,
      },
    ],
    gps: FIX,
    clientOpId: '0b8fad5b-d9cb-469f-a165-000000000010',
    capturedAt: new Date('2026-12-01T09:00:00.000Z'),
    warnings: ['GPS_FAR' as const],
    newId: () => `0b8fad5b-d9cb-469f-a165-${String(nextId++).padStart(12, '0')}`,
  });

  it('records works lines only, never a material line, with the Cairo work day', () => {
    const op = buildRecordOp(input(draftWith({ quantity: '٥٫٥' })));
    expect(op.payload.lines).toEqual([
      expect.objectContaining({
        role: 'work',
        quantity: '5.5',
        performer: { kind: 'self' },
        dimensions: null,
      }),
    ]);
    expect(op.payload.lines.every((l) => l.role === 'work' && l.materials === undefined)).toBe(
      true,
    );
    expect(op.payload.workDate).toBe('2026-12-01');
    expect(op.payload.featureId).toBe(ROUTE);
    expect(op.payload.drawingId).toBeNull();
    expect(op.payload.acknowledgedWarnings).toEqual([]);
  });

  it('sends only the acknowledged warnings that still apply', () => {
    const draft = {
      ...draftWith({ quantity: '5' }),
      acknowledged: ['GPS_FAR' as const, 'ITEM_OVERRUN' as const],
    };
    expect(buildRecordOp(input(draft)).payload.acknowledgedWarnings).toEqual(['GPS_FAR']);
  });

  it('a planning recording carries the drawing and no element', () => {
    let d = addLine(choosePlanning(emptyDraft()), item('6f8fad5b-d9cb-469f-a165-70867728950d'), {
      kind: 'self',
    });
    d = patchLine(d, d.lines[0]?.key ?? '', { quantity: '2' });
    const op = buildRecordOp({ ...input(d), feature: null });
    expect(op.payload.featureId).toBeNull();
    expect(op.payload.drawingId).toBe(drawingLabelless);
    expect(op.payload.workType).toBe('planning');
  });

  it('gives every photo a new id on every build', () => {
    const a = buildRecordOp(input(draftWith({ quantity: '5' })));
    const b = buildRecordOp(input(draftWith({ quantity: '5' })));
    expect(a.payload.photos[0]?.photoId).not.toBe(b.payload.photos[0]?.photoId);
  });
});
