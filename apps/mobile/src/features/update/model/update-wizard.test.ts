import { createProjectCrs } from '@ftth/geo';
import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  draftOfOffered,
  type CatalogItem,
  type LinePerformer,
  type OfferedMaterial,
  type OfflineBundle,
  type OfflineFeature,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';
import {
  acknowledge,
  buildRecordOp,
  bundleLacks,
  canSave,
  chooseWorkType,
  computeWarnings,
  contractorLeft,
  contractorOverruns,
  currentDrawingKind,
  dimensionsOf,
  discardEntries,
  elementOfDraft,
  enteredQuantity,
  featureOf,
  groupBack,
  groupedLinesFor,
  groupView,
  hasEntries,
  openMain,
  openSub,
  parseDimensions,
  ROOT_PATH,
  setWorkDate,
  setWorkDimensions,
  setWorkQuantity,
  parseTypedQuantity,
  visibleProblems,
  nextBlocked,
  startPlanningDraft,
  usesGroups,
  goBack,
  goNext,
  lineMaterialsFailure,
  materialCount,
  materialsOfLine,
  offeredMaterialsFor,
  setLineMaterials,
  itemsForActivity,
  missingPhotos,
  photoRequirementsFor,
  startDraft,
  SELF_PERFORMER as SELF,
  stepProblems,
  stepWork,
  unsyncedTotals,
  workDateOf,
  workLineNeedsBox,
  workLineRecordsPorts,
  portsOfLine,
  setLinePorts,
  workQuantity,
  type CapturedPhoto,
  type UpdateDraft,
  type WorkLine,
} from './update-wizard';

const E = 330_000;
const N = 3_340_000;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const box: OfflineFeature = {
  id: id(1),
  type: 'box',
  code: '1-1',
  layer: 'sub',
  geometry: { type: 'Point', coordinates: [E, N] },
  lengthM: null,
};
const item = (
  n: number,
  workType: CatalogItem['workType'],
  quantity: string,
  recorded = '0',
): CatalogItem => ({
  id: id(100 + n),
  workOrderId: id(99),
  workOrderNumber: 'WO-1',
  lineNo: n,
  code: `C-${n}`,
  description: `item ${n}`,
  unit: 'عدد',
  quantity,
  workType,
  recordedQuantity: recorded,
  contractors: [],
  group: null,
  needsDimensions: false,
});
const contractorLine = (
  n: number,
  quantity: string,
  recordedQuantity = '0',
  registeredOn: string | null = null,
) => ({
  contractorLineId: id(300 + n),
  contractorId: id(400 + n),
  contractorName: `contractor ${n}`,
  scope: null,
  quantity,
  recordedQuantity,
  registeredOn,
});
const via = (n: number): LinePerformer => ({ kind: 'contractor', contractorLineId: id(300 + n) });
const catalog = [item(1, 'civil', '10', '9'), item(2, 'civil', '5'), item(3, 'installation', '3')];
const settings: Pick<OfflineBundle, 'settings'> = {
  settings: {
    gpsWarningDistanceM: 50,
    suggestedQuantity: 'unavailable',
    photoRequirements: {
      status: 'unavailable',
      byWorkType: {},
      fallback: [{ key: 'general', minCount: 1 }],
    },
  },
};
const requirements = photoRequirementsFor(settings, 'civil');
const crs = createProjectCrs(32636);
const gpsAt = (e: number, n: number) => {
  const { lon, lat } = crs.toWgs84({ x: e, y: n });
  return { lon, lat, accuracyM: 5, at: '2026-10-30T08:00:00Z' };
};
const photo: CapturedPhoto = {
  photoId: id(500),
  requirementKey: 'general',
  fileUri: 'file://p.jpg',
  sha256: 'a'.repeat(64),
  sizeBytes: 1234,
  takenAt: '2026-10-30T08:00:00Z',
  gps: null,
};

function complete(): UpdateDraft {
  let draft = startDraft(box);
  draft = chooseWorkType(draft, 'civil');
  draft = stepWork(draft, id(101), SELF, 1);
  draft = stepWork(draft, id(102), SELF, 10);
  return { ...draft, gps: gpsAt(E + 10, N), photos: [photo], step: 'review' };
}

describe('update wizard', () => {
  it('walks the five steps forward only when each is complete, and back freely', () => {
    let draft = startDraft(box);
    expect(draft.label).toBe('1-1');
    expect(goNext(draft, requirements).step).toBe('activity');
    draft = goNext(chooseWorkType(draft, 'civil'), requirements);
    expect(draft.step).toBe('work');
    // ADR-066: no materials step; an update records at least one works line.
    expect(stepProblems(draft, 'work', requirements)).toEqual(['NO_LINES']);
    expect(goNext(draft, requirements).step).toBe('work');
    draft = goNext(stepWork(draft, id(102), SELF, 1), requirements);
    expect(draft.step).toBe('location');
    draft = goNext(draft, requirements);
    expect(draft.step).toBe('photos');
    expect(goNext(draft, requirements).step).toBe('photos'); // photos are mandatory
    draft = goNext({ ...draft, photos: [photo] }, requirements);
    expect(draft.step).toBe('review');
    expect(goBack(goBack(draft)).step).toBe('location');
    expect(goBack(startDraft(box)).step).toBe('activity');
  });

  it('offers only items of the chosen activity and resets lines when it changes', () => {
    expect(itemsForActivity(catalog, 'civil').map((i) => i.code)).toEqual(['C-1', 'C-2']);
    expect(itemsForActivity(catalog, null)).toEqual([]);
    const draft = stepWork(chooseWorkType(startDraft(box), 'civil'), id(101), SELF, 1);
    expect(chooseWorkType(draft, 'civil')).toBe(draft);
    expect(chooseWorkType(draft, 'installation').work).toEqual([]);
  });

  it('knows when leaving would lose an entry, and «حذف التعديلات» puts it all back to zero (owner trial 2026-12-21)', () => {
    const start = startDraft(box);
    // The label defaults to the element code: not an entry of his own.
    expect(hasEntries(start)).toBe(false);
    expect(hasEntries(chooseWorkType(start, 'civil'))).toBe(false);
    const typed = goNext(stepWork(chooseWorkType(start, 'civil'), id(101), SELF, 3), requirements);
    expect(hasEntries(typed)).toBe(true);
    expect(hasEntries({ ...start, photos: [photo] })).toBe(true);
    expect(hasEntries({ ...start, note: 'x' })).toBe(true);
    expect(hasEntries({ ...start, label: '1-1 b' })).toBe(true);
    expect(hasEntries({ ...start, workDate: '2026-10-20' })).toBe(true);
    const cleared = discardEntries({
      ...typed,
      photos: [photo],
      note: 'x',
      workDate: '2026-10-20',
    });
    expect(cleared).toEqual({ ...start, workType: 'civil' });
    expect(hasEntries(cleared)).toBe(false);
    // Picking the same activity again shows nothing of the dropped lines.
    expect(goNext(chooseWorkType(cleared, 'civil'), requirements).work).toEqual([]);
    // «التخطيط» starts at the work step; a discard still lands on the activity step.
    const planning = stepWork(startPlanningDraft(id(9)), id(101), SELF, 1);
    expect(discardEntries(planning)).toMatchObject({
      step: 'activity',
      work: [],
      workType: 'planning',
    });
  });

  it('steps quantities with buttons and removes a line at zero', () => {
    let draft = chooseWorkType(startDraft(box), 'civil');
    draft = stepWork(draft, id(101), SELF, 10);
    draft = stepWork(draft, id(101), SELF, -1);
    expect(draft.work).toEqual([{ itemId: id(101), performer: SELF, quantity: '9' }]);
    expect(stepWork(draft, id(101), SELF, -10).work).toEqual([]);
  });

  it('takes a typed quantity as typed, Arabic digits too, and clears the line when emptied (user test item 27)', () => {
    let draft = chooseWorkType(startDraft(box), 'civil');
    draft = setWorkQuantity(draft, id(101), SELF, '70');
    expect(draft.work).toEqual([{ itemId: id(101), performer: SELF, quantity: '70' }]);
    // The buttons go on from the typed value.
    expect(stepWork(draft, id(101), SELF, 1).work[0]?.quantity).toBe('71');
    draft = setWorkQuantity(draft, id(101), SELF, '12.5');
    expect(workQuantity(draft, id(101), SELF)).toBe('12.5');
    expect(setWorkQuantity(draft, id(101), SELF, '0').work).toEqual([]);
    expect(parseTypedQuantity('٧٠٫٥')).toBe('70.5');
    expect(parseTypedQuantity('.35')).toBe('0.35');
    expect(parseTypedQuantity('')).toBe('0');
    expect(parseTypedQuantity('  ')).toBe('0');
    for (const bad of ['-3', '1.23456', 'abc', '.', '1e3'])
      expect(parseTypedQuantity(bad)).toBeNull();
  });

  it('says «nothing chosen yet» only after «التالي»; an error from what was typed shows at once (user test item 26)', () => {
    expect(visibleProblems(['NO_ACTIVITY'], false)).toEqual([]);
    expect(visibleProblems(['NO_ACTIVITY'], true)).toEqual(['NO_ACTIVITY']);
    expect(visibleProblems(['NO_LINES', 'MATERIALS'], false)).toEqual(['MATERIALS']);
    expect(visibleProblems(['PHOTOS_MISSING'], false)).toEqual([]);
    // «التالي» stays open to say what is missing; a typed error keeps it closed.
    expect(nextBlocked(['NO_LINES', 'PHOTOS_MISSING', 'NO_ACTIVITY'])).toBe(false);
    expect(nextBlocked(['NO_LINES', 'CONTRACTOR_QUANTITY_EXCEEDED'])).toBe(true);
  });

  it('splits one work line between several performers, each with its own quantity', () => {
    let draft = chooseWorkType(startDraft(box), 'civil');
    draft = stepWork(draft, id(101), via(1), 20);
    draft = stepWork(draft, id(101), via(2), 30);
    draft = stepWork(draft, id(101), SELF, 50);
    expect(draft.work.map((line) => line.quantity)).toEqual(['20', '30', '50']);
    // The same performer is the same line, never a second one.
    draft = stepWork(draft, id(101), via(1), 1);
    expect(draft.work).toHaveLength(3);
    expect(workQuantity(draft, id(101), via(1))).toBe('21');
    expect(workQuantity(draft, id(101), via(3))).toBe('0');
    // Removing one performer keeps the others.
    draft = stepWork(draft, id(101), via(2), -30);
    expect(draft.work.map((line) => line.performer)).toEqual([via(1), SELF]);
  });

  it('sends the performer of each work line and never a material line', () => {
    let draft = chooseWorkType(startDraft(box), 'civil');
    draft = stepWork(draft, id(101), via(1), 2);
    draft = stepWork(draft, id(101), SELF, 3);
    const op = buildRecordOp(
      { ...draft, gps: gpsAt(E, N), photos: [photo] },
      { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
      [],
    );
    expect(op.payload.lines).toEqual([
      {
        workOrderItemId: id(101),
        quantity: '2',
        role: 'work',
        performer: via(1),
        dimensions: null,
      },
      { workOrderItemId: id(101), quantity: '3', role: 'work', performer: SELF, dimensions: null },
    ]);
  });

  it('refuses the same performer twice on one work-order line', () => {
    const base = chooseWorkType(startDraft(box), 'civil');
    const duplicated: UpdateDraft = {
      ...base,
      work: [
        { itemId: id(101), performer: via(1), quantity: '1' },
        { itemId: id(101), performer: via(1), quantity: '2' },
      ],
    };
    expect(() =>
      buildRecordOp(
        duplicated,
        { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
        [],
      ),
    ).toThrow();
  });

  describe('contractor quantity left (ADR-052)', () => {
    const withContractors = [
      { ...catalog[0], contractors: [contractorLine(1, '20', '15'), contractorLine(2, '50')] },
    ] as CatalogItem[];
    const draftWith = (performer: LinePerformer, quantity: string): UpdateDraft => ({
      ...chooseWorkType(startDraft(box), 'civil'),
      work: [{ itemId: id(101), performer, quantity }],
    });

    it('is the quantity minus the bundle record minus own unsent updates, never negative', () => {
      const c = contractorLine(1, '20', '15');
      expect(contractorLeft(c, {})).toBe('5');
      expect(contractorLeft(c, { [c.contractorLineId]: '3' })).toBe('2');
      expect(contractorLeft(c, { [c.contractorLineId]: '9' })).toBe('0');
    });

    it('blocks a quantity above what is left, and the step stays locked', () => {
      const ctx = { catalog: withContractors, unsyncedByContractorLine: {} };
      const over = draftWith(via(1), '6');
      expect(contractorOverruns(over, withContractors, {})).toMatchObject([
        { itemId: id(101), left: '5' },
      ]);
      expect(stepProblems(over, 'work', requirements, ctx)).toEqual([
        'CONTRACTOR_QUANTITY_EXCEEDED',
      ]);
      expect(goNext({ ...over, step: 'work' }, requirements, ctx).step).toBe('work');
      expect(
        stepProblems({ ...over, gps: null, photos: [photo] }, 'review', requirements, ctx),
      ).toContain('CONTRACTOR_QUANTITY_EXCEEDED');
      expect(contractorOverruns(draftWith(via(1), '5'), withContractors, {})).toEqual([]);
      // The company itself has no limit.
      expect(contractorOverruns(draftWith(SELF, '9999'), withContractors, {})).toEqual([]);
    });

    const entry = (
      state: OutboxEntry['state'],
      capturedAt: string,
      quantity: string,
      appliedAt: string | null = null,
    ): OutboxEntry => ({
      clientOpId: id(700),
      state,
      attempts: 0,
      updateId: null,
      rejection: null,
      appliedAt,
      op: {
        kind: 'execution_update.record',
        clientOpId: id(700),
        capturedAt,
        payload: {
          featureId: id(1),
          drawingId: null,
          designRevisionId: id(2),
          workType: 'civil',
          lines: [
            {
              workOrderItemId: id(101),
              quantity,
              role: 'work',
              performer: via(1),
              dimensions: null,
            },
            {
              workOrderItemId: id(101),
              quantity: '1',
              role: 'work',
              performer: SELF,
              dimensions: null,
            },
            {
              workOrderItemId: id(102),
              quantity: '1',
              role: 'material',
              performer: null,
              dimensions: null,
            },
          ],
          label: null,
          note: null,
          gps: null,
          photos: [],
          acknowledgedWarnings: [],
          workDate: null,
        },
      },
    });

    it('counts the own outbox, without rejected updates or those the bundle counts', () => {
      const since = '2026-10-30T08:00:00.000Z';
      const totals = unsyncedTotals(
        [
          entry('pending', '2026-10-30T09:00:00.000Z', '2'),
          entry('applied', '2026-10-30T09:30:00.000Z', '1'),
          entry('rejected', '2026-10-30T09:40:00.000Z', '100'),
          // Applied by an older app version before the bundle was built: counted by the server.
          entry('applied', '2026-10-30T07:00:00.000Z', '100'),
        ],
        since,
      );
      expect(totals.byContractorLine).toEqual({ [id(301)]: '3' });
      expect(totals.byItem).toEqual({ [id(101)]: '5', [id(102)]: '2' });
      // 5 left - 3 recorded on this phone = 2: three is too much.
      expect(
        contractorOverruns(draftWith(via(1), '3'), withContractors, totals.byContractorLine),
      ).toHaveLength(1);
      expect(
        contractorOverruns(draftWith(via(1), '2'), withContractors, totals.byContractorLine),
      ).toHaveLength(0);
    });

    // The bundle is refreshed quietly while the map is open (owner trial 2026-12-21): what is left
    // of a contractor must stay right before and after each refresh.
    describe('across a refresh of the bundle', () => {
      const left = (entries: OutboxEntry[], bundleTime: string, recorded: string) =>
        contractorLeft(
          contractorLine(1, '20', recorded),
          unsyncedTotals(entries, bundleTime).byContractorLine,
        );

      it('always counts an update not sent yet, even captured before the bundle', () => {
        // Recorded offline at 07:00; the bundle refreshed at 10:00 while the push still failed.
        const unsent = [entry('pending', '2026-10-30T07:00:00.000Z', '4')];
        expect(left(unsent, '2026-10-30T06:00:00.000Z', '15')).toBe('1');
        expect(left(unsent, '2026-10-30T10:00:00.000Z', '15')).toBe('1');
      });

      it('counts a sent update once: by the phone before the refresh, by the server after it', () => {
        // Applied by the server at 09:00 (its clock); the phone's clock is a day ahead.
        const sent = [
          entry('applied', '2026-10-31T09:00:00.000Z', '4', '2026-10-30T09:00:00.000Z'),
        ];
        // Bundle of 08:00: the server did not have it yet → 20 - 15 - 4.
        expect(left(sent, '2026-10-30T08:00:00.000Z', '15')).toBe('1');
        // Bundle of 10:00 counts it in its 19 → 20 - 19, not 20 - 19 - 4.
        expect(left(sent, '2026-10-30T10:00:00.000Z', '19')).toBe('1');
        // Built in the same millisecond as the answer: already in the server's number.
        expect(left(sent, '2026-10-30T09:00:00.000Z', '19')).toBe('1');
      });

      it('never loses a sent update when the phone clock is behind', () => {
        // Captured "yesterday" by a phone clock a day behind, applied after the bundle was built.
        const sent = [
          entry('applied', '2026-10-29T09:00:00.000Z', '4', '2026-10-30T09:00:00.000Z'),
        ];
        expect(left(sent, '2026-10-30T08:00:00.000Z', '15')).toBe('1');
      });

      it('counts a push whose answer was lost until it is confirmed, then leaves it to the server', () => {
        // The server saved it, the answer never came: the phone still holds it as unsent. The
        // refreshed bundle counts it too, so for a while less is shown left, never more.
        const cut = [entry('pending', '2026-10-30T07:00:00.000Z', '4')];
        expect(left(cut, '2026-10-30T10:00:00.000Z', '19')).toBe('0');
        // The resend comes back as a duplicate at 10:05; the next refresh at 10:06 settles it.
        const confirmed = [
          entry('applied', '2026-10-30T07:00:00.000Z', '4', '2026-10-30T10:05:00.000Z'),
        ];
        expect(left(confirmed, '2026-10-30T10:06:00.000Z', '19')).toBe('1');
      });

      it('compares server times as instants, whatever their offset', () => {
        const sent = [
          entry('applied', '2026-10-30T09:00:00.000Z', '4', '2026-10-30T11:00:00+02:00'),
        ];
        expect(bundleLacks(sent[0] as OutboxEntry, '2026-10-30T09:30:00.000Z')).toBe(false);
        expect(bundleLacks(sent[0] as OutboxEntry, '2026-10-30T08:30:00.000Z')).toBe(true);
        expect(bundleLacks(entry('rejected', '2026-10-30T09:00:00.000Z', '4'), '')).toBe(false);
      });
    });
  });

  it('uses the generic photo requirement until Phase 2 rules exist', () => {
    expect(requirements).toEqual([{ key: 'general', minCount: 1 }]);
    const withRules: Pick<OfflineBundle, 'settings'> = {
      settings: {
        ...settings.settings,
        photoRequirements: {
          status: 'available',
          byWorkType: {
            civil: [
              { key: 'before', minCount: 1 },
              { key: 'after', minCount: 2 },
            ],
          },
          fallback: [],
        },
      },
    };
    const rules = photoRequirementsFor(withRules, 'civil');
    const draft = { ...startDraft(box), photos: [{ ...photo, requirementKey: 'after' }] };
    expect(missingPhotos(draft, rules)).toEqual([
      { key: 'before', minCount: 1 },
      { key: 'after', minCount: 1 },
    ]);
  });

  it('warns about GPS distance beyond 50 m, missing GPS and overruns, including unsynced work', () => {
    const ctx = { crsEpsg: 32636, gpsWarningDistanceM: 50, catalog, unsyncedByItem: {} };
    const near = computeWarnings(complete(), ctx);
    expect(near.warnings).toEqual(['ITEM_OVERRUN']); // item 1: 9 recorded + 1 = 10 ok; item 2: 10 > 5
    expect(near.overrunItemIds).toEqual([id(102)]);
    expect(near.gpsDistanceM).toBeCloseTo(10, 3);

    const far = computeWarnings({ ...complete(), gps: gpsAt(E + 60, N) }, ctx);
    expect(far.warnings).toContain('GPS_FAR');
    expect(computeWarnings({ ...complete(), gps: null }, ctx).warnings).toContain(
      'GPS_UNAVAILABLE',
    );

    const unsynced = computeWarnings(complete(), {
      ...ctx,
      unsyncedByItem: { [id(101)]: '0.0001' },
    });
    expect(unsynced.overrunItemIds).toEqual([id(101), id(102)]);
  });

  it('saves only after every warning is acknowledged, and builds a valid operation', () => {
    const ctx = { crsEpsg: 32636, gpsWarningDistanceM: 50, catalog, unsyncedByItem: {} };
    let draft = complete();
    const { warnings } = computeWarnings(draft, ctx);
    expect(canSave(draft, requirements, warnings)).toBe(false);
    draft = acknowledge(draft, warnings);
    expect(canSave(draft, requirements, warnings)).toBe(true);
    expect(canSave({ ...draft, photos: [] }, requirements, warnings)).toBe(false);

    const op = buildRecordOp(
      { ...draft, note: '  حفر يدوي  ', label: ' ' },
      { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00+02:00', designRevisionId: id(901) },
      warnings,
    );
    expect(op.payload.lines).toEqual([
      { workOrderItemId: id(101), quantity: '1', role: 'work', performer: SELF, dimensions: null },
      { workOrderItemId: id(102), quantity: '10', role: 'work', performer: SELF, dimensions: null },
    ]);
    expect(op.payload.note).toBe('حفر يدوي');
    expect(op.payload.label).toBeNull();
    expect(op.payload.acknowledgedWarnings).toEqual(['ITEM_OVERRUN']);
    expect(() =>
      buildRecordOp(
        startDraft(box),
        { clientOpId: id(1), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(2) },
        [],
      ),
    ).toThrow('No activity chosen');
  });
});

describe('groups, dimensions and «التخطيط» (ADR-056)', () => {
  const grouped = (
    n: number,
    main: string,
    sub: string | null,
    extra: Partial<CatalogItem> = {},
  ): CatalogItem => ({
    ...item(n, 'civil', '100'),
    group: { main, sub },
    ...extra,
  });
  const lines = [
    grouped(1, 'حفر', 'يدوي', { unit: 'م3', needsDimensions: true }),
    grouped(2, 'حفر', null),
    grouped(3, 'حفر', 'آلي'),
    grouped(4, 'مواسير', 'قطر 110'),
    grouped(5, 'ODF', null),
  ];
  const map = [
    { element: 'route_secondary' as const, mains: ['حفر', 'مواسير', 'غير موجود'] },
    { element: 'planning' as const, mains: ['As Built'] },
  ];
  const groups = groupedLinesFor({ elementGroups: map }, 'route_secondary', lines);

  it('keeps the flat list when the server sends no map', () => {
    expect(usesGroups({ elementGroups: [] })).toBe(false);
    expect(usesGroups({ elementGroups: map })).toBe(true);
  });

  it('shows only the main groups of the element that have lines, in map order', () => {
    const view = groupView(groups, ROOT_PATH);
    expect(view.level).toBe('main');
    expect(view.level === 'main' && view.mains.map((m) => [m.name, m.lines.length])).toEqual([
      ['حفر', 3],
      ['مواسير', 1],
    ]);
  });

  it('goes main, sub, lines with lines without a sub group shown directly, and back', () => {
    let path = openMain('حفر');
    const sub = groupView(groups, path);
    expect(sub.level === 'sub' && sub.subs.map((s) => s.name)).toEqual(['يدوي', 'آلي']);
    expect(sub.level === 'sub' && sub.direct.map((l) => l.code)).toEqual(['C-2']);
    path = openSub(path, 'يدوي');
    const lineView = groupView(groups, path);
    expect(lineView.level === 'lines' && lineView.lines.map((l) => l.code)).toEqual(['C-1']);
    path = groupBack(path);
    expect(path).toEqual({ main: 'حفر', sub: null });
    expect(groupBack(path)).toEqual(ROOT_PATH);
    expect(groupBack(ROOT_PATH)).toEqual(ROOT_PATH);
  });

  it('takes the element from the tapped feature and the kind of the open drawing', () => {
    const drawing = (kind: 'general' | 'secondary') => ({
      drawings: [{ drawingId: id(800), kind }] as OfflineBundle['drawings'],
      revision: { drawingId: id(800) } as OfflineBundle['revision'],
    });
    const route = { ...box, type: 'route' as const };
    const draft = startDraft(route);
    expect(elementOfDraft(draft, currentDrawingKind(drawing('secondary')))).toBe('route_secondary');
    expect(elementOfDraft(draft, currentDrawingKind(drawing('general')))).toBe('route_general');
    // unknown drawing: General
    expect(currentDrawingKind({ drawings: [], revision: null })).toBe('general');
    expect(elementOfDraft(startDraft(box), 'general')).toBe('box');
    expect(elementOfDraft(startPlanningDraft(id(800)), 'secondary')).toBe('planning');
  });

  describe('dimensions', () => {
    const dig = id(101);
    const dims = { lengthM: '10', widthM: '0.35', depthM: '0.9' };
    const base = chooseWorkType(startDraft(box), 'civil');

    it('computes the quantity as L x W x D and carries the dimensions on the line', () => {
      const draft = setWorkDimensions(base, dig, SELF, dims);
      expect(workQuantity(draft, dig, SELF)).toBe('3.15');
      expect(dimensionsOf(draft, dig, SELF)).toEqual(dims);
      const op = buildRecordOp(
        { ...draft, photos: [photo], step: 'review' },
        { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
        [],
      );
      expect(op.payload.lines).toEqual([
        { workOrderItemId: dig, quantity: '3.15', role: 'work', performer: SELF, dimensions: dims },
      ]);
    });

    it('replaces the dimensions of the same line and performer, and keeps other performers', () => {
      let draft = setWorkDimensions(base, dig, SELF, dims);
      draft = setWorkDimensions(draft, dig, via(1), { ...dims, depthM: '1' });
      draft = setWorkDimensions(draft, dig, SELF, { lengthM: '2', widthM: '2', depthM: '2' });
      expect(draft.work).toHaveLength(2);
      expect(workQuantity(draft, dig, SELF)).toBe('8');
      expect(workQuantity(draft, dig, via(1))).toBe('3.5');
      expect(setWorkDimensions(draft, dig, SELF, null).work).toHaveLength(1);
    });

    it('does not let the stepper change a dimensioned quantity', () => {
      const draft = setWorkDimensions(base, dig, SELF, dims);
      expect(stepWork(draft, dig, SELF, 10)).toBe(draft);
    });

    it('accepts only positive decimals with at most 4 decimals, Arabic digits and marks included', () => {
      expect(parseDimensions({ lengthM: '10', widthM: '0,35', depthM: '٠٫٩' })).toEqual(dims);
      expect(parseDimensions({ lengthM: '10', widthM: '.35', depthM: '٫٩' })).toEqual(dims);
      expect(parseDimensions({ lengthM: '10.', widthM: '،35', depthM: '.9' })).toEqual(dims);
      for (const bad of ['', '.', '0', '0.0', '1.23456', 'abc', '-1']) {
        expect(parseDimensions({ lengthM: bad, widthM: '1', depthM: '1' })).toBeNull();
      }
      // a volume that rounds to zero records nothing
      const tiny = { lengthM: '0.0001', widthM: '0.0001', depthM: '0.0001' };
      expect(setWorkDimensions(base, dig, SELF, tiny).work).toEqual([]);
    });

    it('counts the typed total of a line for the group totals', () => {
      let draft = setWorkDimensions(base, dig, SELF, dims);
      draft = setWorkDimensions(draft, dig, via(1), dims);
      expect(enteredQuantity(draft, dig)).toBe('6.3');
      expect(enteredQuantity(draft, id(102))).toBe('0');
    });
  });

  describe('planning update', () => {
    const drawingId = id(800);
    const draft = startPlanningDraft(drawingId);

    it('starts with no element, planning as the activity and an empty label', () => {
      expect(featureOf(draft)).toBeNull();
      expect(draft).toMatchObject({ workType: 'planning', label: '', step: 'work' });
    });

    it('builds a payload with featureId null and the drawing', () => {
      const withLine = {
        ...draft,
        photos: [photo],
        work: [{ itemId: id(101), performer: SELF, quantity: '2' }],
      };
      const op = buildRecordOp(
        withLine,
        { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
        [],
      );
      expect(op.payload).toMatchObject({
        featureId: null,
        drawingId,
        workType: 'planning',
        label: null,
      });
    });

    it('never warns GPS_FAR, whatever the distance; only a missing fix is reported', () => {
      const ctx = { crsEpsg: 32636, gpsWarningDistanceM: 50, catalog, unsyncedByItem: {} };
      const far = computeWarnings({ ...draft, gps: gpsAt(E + 5000, N) }, ctx);
      expect(far.warnings).toEqual([]);
      expect(far.gpsDistanceM).toBeNull();
      expect(computeWarnings(draft, ctx).warnings).toEqual(['GPS_UNAVAILABLE']);
    });

    it('an element draft still carries drawingId null', () => {
      const op = buildRecordOp(
        { ...complete(), step: 'review' },
        { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
        [],
      );
      expect(op.payload).toMatchObject({ featureId: box.id, drawingId: null });
    });
  });
});

describe('work date (ADR-057)', () => {
  const TODAY = '2026-11-11';
  const registered = [
    {
      ...item(1, 'civil', '10'),
      contractors: [contractorLine(1, '5', '0', '2026-11-05'), contractorLine(2, '5', '0', null)],
    },
  ];

  it('starts at today and sends today, read in Cairo at the moment of saving', () => {
    const draft = acknowledge(complete(), ['ITEM_OVERRUN']);
    expect(workDateOf(draft, TODAY)).toBe(TODAY);
    // 23:30 UTC on the 10th is the 11th in Cairo.
    const op = buildRecordOp(
      draft,
      { clientOpId: id(900), capturedAt: '2026-11-10T23:30:00Z', designRevisionId: id(901) },
      ['ITEM_OVERRUN'],
    );
    expect(op.payload.workDate).toBe('2026-11-11');
  });

  it('takes any earlier day, with no limit, and brings a later day back to today', () => {
    const draft = complete();
    const earlier = setWorkDate(draft, '2024-02-29', TODAY, catalog);
    expect(earlier.workDate).toBe('2024-02-29');
    const op = buildRecordOp(
      acknowledge(earlier, ['ITEM_OVERRUN']),
      { clientOpId: id(900), capturedAt: '2026-11-11T10:00:00Z', designRevisionId: id(901) },
      ['ITEM_OVERRUN'],
    );
    expect(op.payload.workDate).toBe('2024-02-29');
    expect(setWorkDate(earlier, '2026-11-12', TODAY, catalog).workDate).toBeNull();
    expect(setWorkDate(earlier, TODAY, TODAY, catalog).workDate).toBeNull();
  });

  it('drops the work of a contractor not registered on the picked day, keeping the rest', () => {
    let draft = chooseWorkType(startDraft(box), 'civil');
    draft = stepWork(draft, id(101), via(1), 1);
    draft = stepWork(draft, id(101), via(2), 1);
    draft = stepWork(draft, id(101), SELF, 1);
    const before = setWorkDate(draft, '2026-11-04', TODAY, registered);
    expect(before.work.map((line) => line.performer)).toEqual([via(2), SELF]);
    const sameDay = setWorkDate(draft, '2026-11-05', TODAY, registered);
    expect(sameDay.work).toHaveLength(3);
  });

  it('blocks the work step on a future work date set by other code', () => {
    const draft = { ...complete(), step: 'work' as const, workDate: '2026-11-12' };
    const ctx = { catalog, unsyncedByContractorLine: {}, today: TODAY };
    expect(stepProblems(draft, 'work', requirements, ctx)).toEqual(['WORK_DATE_IN_FUTURE']);
  });
});

describe('materials under a works line (ADR-066)', () => {
  const offered = (name: string, kind: 'abf' | 'box', main: string): OfferedMaterial => ({
    name,
    unit: 'م',
    state: { kind, specs: {}, main, place: null, source: 'rule' },
  });
  const ABF = offered('كابل ABF 24', 'abf', BLOWING_MAIN_GROUP);
  const BOX = offered('بوكس 8', 'box', BOX_MAIN_GROUP);
  const bundle = { materials: [ABF, BOX] };
  const blowing: CatalogItem = {
    ...item(4, 'installation', '500'),
    group: { main: BLOWING_MAIN_GROUP, sub: null },
  };
  const onCabinet: OfflineFeature = { ...box, hasCabinet: true };
  const start = () =>
    stepWork(chooseWorkType(startDraft(onCabinet), 'installation'), blowing.id, SELF, 10);
  const ctx = { catalog: [blowing], unsyncedByContractorLine: {} };

  it('offers the contract materials of the line main group, never on «التخطيط»', () => {
    const draft = start();
    expect(offeredMaterialsFor(bundle, draft, blowing)).toEqual([ABF]);
    expect(offeredMaterialsFor(bundle, draft, item(1, 'civil', '1'))).toEqual([]);
    expect(offeredMaterialsFor({}, draft, blowing)).toEqual([]); // an older server: no list
    const planning = { ...startPlanningDraft(id(77)), workType: 'planning' as const };
    expect(offeredMaterialsFor(bundle, planning, blowing)).toEqual([]);
  });

  it('offers only the cables inside the capacity the line names (ADR-095, owner 2026-12-26)', () => {
    const cable = (cores: string): OfferedMaterial => ({
      name: `ABF ${cores}`,
      unit: 'م',
      state: {
        kind: 'abf',
        specs: { cores },
        main: BLOWING_MAIN_GROUP,
        place: null,
        source: 'rule',
      },
    });
    const list = { materials: ['4', '8', '36', '144'].map(cable) };
    const upTo12: CatalogItem = {
      ...blowing,
      description: 'تركيب كوابل فيبر يسعات من 2 الي 12 باستخدام تقنية الدفع الهوائي',
    };
    const names = (line: CatalogItem) =>
      offeredMaterialsFor(list, start(), line).map((material) => material.name);
    expect(names(upTo12)).toEqual(['ABF 4', 'ABF 8']);
    expect(
      names({
        ...blowing,
        description: 'تركيب كوابل',
        group: { main: BLOWING_MAIN_GROUP, sub: 'أكبر من 12 لحد 288' },
      }),
    ).toEqual(['ABF 36', 'ABF 144']);
  });

  it('keeps the materials of a line stepped to zero and back, and drops them with the activity', () => {
    let draft = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(ABF, '10')]);
    draft = stepWork(draft, blowing.id, SELF, -10);
    expect(materialCount(draft)).toBe(0); // the line is gone: nothing counted or sent
    draft = stepWork(draft, blowing.id, SELF, 10);
    expect(materialsOfLine(draft, blowing.id, SELF)).toHaveLength(1);
    expect(materialCount(draft)).toBe(1);
    expect(chooseWorkType(draft, 'civil').lineMaterials).toEqual({});
    expect(setLineMaterials(draft, blowing.id, SELF, []).lineMaterials).toEqual({});
  });

  it('blocks the work step while a material is incomplete or the blown cable is not the line', () => {
    const incomplete = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(ABF, '')]);
    // A field still empty waits for «التالي» (PR 7): not red before, and «التالي» stays open to say it.
    const empty = stepProblems(incomplete, 'work', requirements, ctx);
    expect(empty).toEqual(['MATERIALS_EMPTY']);
    expect(visibleProblems(empty, false)).toEqual([]);
    expect(visibleProblems(empty, true)).toEqual(['MATERIALS_EMPTY']);
    expect(nextBlocked(empty)).toBe(false);
    expect(canSave(incomplete, requirements, [], ctx)).toBe(false);
    // A wrong value is said at once and closes «التالي».
    const wrong = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(ABF, '0')]);
    expect(stepProblems(wrong, 'work', requirements, ctx)).toEqual(['MATERIALS']);
    expect(nextBlocked(stepProblems(wrong, 'work', requirements, ctx))).toBe(true);
    const short = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(ABF, '9')]);
    expect(lineMaterialsFailure(short, short.work[0] as WorkLine, blowing, false)?.problem).toBe(
      'CABLE_MISMATCH',
    );
    expect(stepProblems(short, 'work', requirements, ctx)).toEqual(['MATERIALS']);
    const exact = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(ABF, '١٠')]);
    expect(stepProblems(exact, 'work', requirements, ctx)).toEqual([]);
  });

  describe('a box is not saved without its box material (ADR-084)', () => {
    // A BOX line split by part, as the owner's trial contractor sheets split 2-12-4-2.
    const RISER = {
      ...offered('طالعة بوكس', 'box', BOX_MAIN_GROUP),
      state: { ...BOX.state, kind: 'box_riser' as const },
    };
    const boxList = { materials: [ABF, BOX, RISER] };
    const part = (n: number, scope: string) => ({ ...contractorLine(n, '10'), scope });
    const boxLine: CatalogItem = {
      ...item(5, 'installation', '10'),
      group: { main: BOX_MAIN_GROUP, sub: null },
      contractors: [part(1, 'تركيب البوكس'), part(2, 'لحام البوكس')],
    };
    const whole: CatalogItem = { ...item(6, 'installation', '10'), group: boxLine.group };
    const boxCtx = {
      catalog: [boxLine, whole],
      unsyncedByContractorLine: {},
      materials: boxList.materials,
    };
    const on = (target: OfflineFeature, line: CatalogItem, performer: LinePerformer) =>
      stepWork(chooseWorkType(startDraft(target), 'installation'), line.id, performer, 1);
    const withBox = (draft: UpdateDraft, line: CatalogItem, performer: LinePerformer) =>
      setLineMaterials(draft, line.id, performer, [
        { ...draftOfOffered(BOX, '1'), bundleNo: '1', tubeColour: 'أزرق' },
      ]);

    it('blocks «تركيب البوكس» and a line given whole until the box is under it', () => {
      for (const [line, performer] of [
        [boxLine, via(1)],
        [boxLine, { kind: 'self', scope: 'تركيب البوكس' }],
        [whole, SELF],
      ] as const) {
        const draft = on(onCabinet, line, performer);
        expect(stepProblems(draft, 'work', requirements, boxCtx)).toEqual(['MATERIALS']);
        const offeredHere = offeredMaterialsFor(boxList, draft, line);
        expect(workLineNeedsBox(draft, performer, line, offeredHere)).toBe(true);
        expect(
          lineMaterialsFailure(draft, draft.work[0] as WorkLine, line, true)?.message.key,
        ).toBe('installedMaterials.conflict.BOX_MATERIAL_REQUIRED');
        const riserOnly = setLineMaterials(draft, line.id, performer, [draftOfOffered(RISER, '1')]);
        expect(stepProblems(riserOnly, 'work', requirements, boxCtx)).toEqual(['MATERIALS']);
        expect(stepProblems(withBox(draft, line, performer), 'work', requirements, boxCtx)).toEqual(
          [],
        );
      }
    });

    it('asks nothing of the other parts, of another element, or with no box in the list', () => {
      const splice = on(onCabinet, boxLine, via(2));
      expect(stepProblems(splice, 'work', requirements, boxCtx)).toEqual([]);
      const cabinet: OfflineFeature = { ...onCabinet, id: id(2), type: 'cabinet' };
      const onOther = on(cabinet, whole, SELF);
      expect(
        workLineNeedsBox(onOther, SELF, whole, offeredMaterialsFor(boxList, onOther, whole)),
      ).toBe(false);
      const noBox = { ...boxCtx, materials: [ABF, RISER] };
      expect(stepProblems(on(onCabinet, whole, SELF), 'work', requirements, noBox)).toEqual([]);
    });
  });

  describe('the box ports in the cabinet (ADR-085)', () => {
    const part = (n: number, scope: string) => ({ ...contractorLine(n, '10'), scope });
    const boxLine: CatalogItem = {
      ...item(5, 'installation', '10'),
      group: { main: BOX_MAIN_GROUP, sub: null },
      contractors: [part(1, 'تركيب البوكس'), part(2, 'لحام البوكس')],
    };
    const whole: CatalogItem = { ...item(6, 'installation', '10'), group: boxLine.group };
    const ctx = { catalog: [boxLine, whole], unsyncedByContractorLine: {}, materials: [] };
    const on = (line: CatalogItem, performer: LinePerformer) =>
      stepWork(chooseWorkType(startDraft(onCabinet), 'installation'), line.id, performer, 1);
    const row = (odf: string, cassette: string, from: string, to: string) => ({
      odf,
      cassette,
      from,
      to,
    });

    it('is offered under the box line given whole or «لحام البوكس» only', () => {
      expect(workLineRecordsPorts(on(whole, SELF), SELF, whole)).toBe(true);
      expect(workLineRecordsPorts(on(boxLine, via(2)), via(2), boxLine)).toBe(true);
      const ownSplice: LinePerformer = { kind: 'self', scope: 'لحام البوكس' };
      expect(workLineRecordsPorts(on(boxLine, ownSplice), ownSplice, boxLine)).toBe(true);
      expect(workLineRecordsPorts(on(boxLine, via(1)), via(1), boxLine)).toBe(false);
      const planning = chooseWorkType(startDraft(onCabinet), 'planning');
      expect(workLineRecordsPorts(planning, SELF, whole)).toBe(false);
    });

    it('is optional; a wrong row blocks «التالي» and counts as typed', () => {
      const draft = on(boxLine, via(2));
      expect(stepProblems(draft, 'work', requirements, ctx)).toEqual([]);
      const wrong = setLinePorts(draft, boxLine.id, via(2), [row('2', '1', '8', '3')]);
      expect(stepProblems(wrong, 'work', requirements, ctx)).toEqual(['ODF_PORTS']);
      expect(
        hasEntries(setLinePorts(startDraft(onCabinet), boxLine.id, via(2), [row('2', '', '', '')])),
      ).toBe(true);
      const blank = setLinePorts(draft, boxLine.id, via(2), [row('', '', '', '')]);
      expect(stepProblems(blank, 'work', requirements, ctx)).toEqual([]);
    });

    it('sends the ports with their line, Arabic digits read, blank rows skipped', () => {
      const draft = setLinePorts(on(boxLine, via(2)), boxLine.id, via(2), [
        row('٢', '١', '١', '٤'),
        row('', '', '', ''),
        row('2', '2', '9', '9'),
      ]);
      expect(portsOfLine(draft, boxLine.id, via(2))).toHaveLength(3);
      const op = buildRecordOp(
        { ...draft, gps: gpsAt(E, N), photos: [photo] },
        { clientOpId: id(950), capturedAt: '2026-12-24T10:00:00Z', designRevisionId: id(951) },
        [],
      );
      expect(op.payload.lines[0]?.odfPorts).toEqual([
        { odf: 2, cassette: 1, from: 1, to: 4 },
        { odf: 2, cassette: 2, from: 9, to: 9 },
      ]);
      const bare = buildRecordOp(
        { ...on(boxLine, via(2)), gps: gpsAt(E, N), photos: [photo] },
        { clientOpId: id(952), capturedAt: '2026-12-24T10:00:00Z', designRevisionId: id(953) },
        [],
      );
      expect(bare.payload.lines[0]).not.toHaveProperty('odfPorts');
    });
  });

  it('sends the materials with their line, numbers converted, and nothing under a bare line', () => {
    let draft = setLineMaterials(start(), blowing.id, SELF, [
      { ...draftOfOffered(ABF, '10'), drumStart: '٤٠٠٠', drumEnd: '3990' },
    ]);
    draft = stepWork(draft, blowing.id, via(1), 2);
    const op = buildRecordOp(
      { ...draft, gps: gpsAt(E, N), photos: [photo] },
      { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
      [],
    );
    expect(op.payload.lines).toEqual([
      {
        workOrderItemId: blowing.id,
        quantity: '10',
        role: 'work',
        performer: SELF,
        dimensions: null,
        materials: [
          {
            name: 'كابل ABF 24',
            quantity: '10',
            details: {
              drumStart: '4000',
              drumEnd: '3990',
              bundleNo: null,
              tubeColour: null,
              address: null,
            },
          },
        ],
      },
      {
        workOrderItemId: blowing.id,
        quantity: '2',
        role: 'work',
        performer: via(1),
        dimensions: null,
      },
    ]);
    expect(op.payload.lines.some((line) => line.role === 'material')).toBe(false);
  });

  it('refuses to build an update whose materials are not valid', () => {
    const draft = setLineMaterials(start(), blowing.id, SELF, [draftOfOffered(BOX, '1')]);
    expect(() =>
      buildRecordOp(
        { ...draft, photos: [photo] },
        { clientOpId: id(900), capturedAt: '2026-10-30T10:00:00Z', designRevisionId: id(901) },
        [],
      ),
    ).toThrow('The materials are not valid');
  });
});
