import type { CatalogItem, LinePart, OfflineFeature, PhotoRequirement } from '@ftth/shared';
import { offeredPartKinds, tapPart, NO_PROGRESS, shownPartOf } from './part-picker';
import {
  buildRecordOp,
  chooseWorkType,
  goBack,
  goNext,
  hasEntries,
  linesWithoutPart,
  needsPart,
  ownPartOf,
  partOfLine,
  retarget,
  SELF_PERFORMER as SELF,
  setLinePart,
  setPart,
  setWorkQuantity,
  startDraft,
  stepProblems,
  stepsOf,
  type UpdateDraft,
} from './update-wizard';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const route: OfflineFeature = {
  id: id(1),
  type: 'route',
  code: 'R-1',
  layer: 'duct',
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [100, 0],
    ],
  },
  lengthM: '100',
};
const box: OfflineFeature = {
  id: id(2),
  type: 'box',
  code: '1-1',
  layer: 'sub',
  geometry: { type: 'Point', coordinates: [0, 0] },
  lengthM: null,
};
const item = (n: number, description: string, main: string | null = null): CatalogItem => ({
  id: id(100 + n),
  workOrderId: id(99),
  workOrderNumber: 'WO-1',
  lineNo: n,
  code: `C-${n}`,
  description,
  unit: 'م',
  quantity: '1000',
  workType: 'civil',
  recordedQuantity: '0',
  contractors: [],
  group: main === null ? null : { main, sub: null },
  needsDimensions: false,
});
const laying = item(1, 'laying');
const digging = item(2, 'digging');
const REQUIREMENTS: PhotoRequirement[] = [];

const withLines = (feature: OfflineFeature): UpdateDraft => {
  let draft: UpdateDraft = { ...startDraft(feature), workType: 'civil', step: 'work' };
  draft = setWorkQuantity(draft, laying.id, SELF, '40');
  return setWorkQuantity(draft, digging.id, SELF, '30');
};
const WHOLE: LinePart = { kind: 'whole' };
const BETWEEN: LinePart = { kind: 'between', from: [10, 0], to: [60, 0] };
const POINT: LinePart = { kind: 'point', at: [50, 0] };

describe('the executed part in the wizard (ADR-097)', () => {
  it('adds the step only for a route', () => {
    expect(stepsOf(withLines(route))).toContain('part');
    expect(stepsOf(withLines(box))).not.toContain('part');
    expect(needsPart(withLines(route))).toBe(true);
    expect(
      needsPart({ target: { kind: 'planning', drawingId: id(9) }, workType: 'planning' }),
    ).toBe(false);
  });

  it('goes work › part › location on a route, and work › location elsewhere', () => {
    const onRoute = goNext(withLines(route), REQUIREMENTS);
    expect(onRoute.step).toBe('part');
    // The part is required: next stays here until every line has one.
    expect(goNext(onRoute, REQUIREMENTS).step).toBe('part');
    expect(goNext(setPart(onRoute, WHOLE), REQUIREMENTS).step).toBe('location');
    expect(goBack({ ...onRoute, step: 'location' }).step).toBe('part');
    expect(goNext(withLines(box), REQUIREMENTS).step).toBe('location');
    expect(goBack({ ...withLines(box), step: 'location' }).step).toBe('work');
  });

  it('is one part for the whole recording, and a line may have another', () => {
    let draft = setPart(withLines(route), WHOLE);
    expect(partOfLine(draft, laying.id, SELF)).toEqual(WHOLE);
    expect(partOfLine(draft, digging.id, SELF)).toEqual(WHOLE);
    draft = setLinePart(draft, digging.id, SELF, BETWEEN);
    expect(partOfLine(draft, laying.id, SELF)).toEqual(WHOLE);
    expect(partOfLine(draft, digging.id, SELF)).toEqual(BETWEEN);
    expect(ownPartOf(draft, laying.id, SELF)).toBeNull();
    // «استخدام الجزء المشترك».
    draft = setLinePart(draft, digging.id, SELF, null);
    expect(partOfLine(draft, digging.id, SELF)).toEqual(WHOLE);
  });

  it('requires a part on every line of a route, from the common one or its own', () => {
    const draft = withLines(route);
    expect(stepProblems(draft, 'part', REQUIREMENTS)).toEqual(['PART_MISSING']);
    expect(linesWithoutPart(draft)).toHaveLength(2);
    const onlyOne = setLinePart(draft, laying.id, SELF, POINT);
    expect(linesWithoutPart(onlyOne).map((line) => line.itemId)).toEqual([digging.id]);
    expect(stepProblems(setPart(onlyOne, WHOLE), 'part', REQUIREMENTS)).toEqual([]);
    // The review step says it too, so a recording cannot be saved without it.
    expect(stepProblems(draft, 'review', REQUIREMENTS)).toContain('PART_MISSING');
    // A box needs none.
    expect(stepProblems(withLines(box), 'part', REQUIREMENTS)).toEqual([]);
  });

  it('is cleared when the element changes, and the lines stay', () => {
    const draft = setLinePart(setPart(withLines(route), WHOLE), digging.id, SELF, BETWEEN);
    const moved = retarget(draft, { ...route, id: id(3), code: 'R-2' });
    expect(moved.part).toBeNull();
    expect(moved.linePart).toEqual({});
    expect(moved.work).toHaveLength(2);
    expect(moved.label).toBe('R-2');
    // The same element: nothing is lost.
    expect(retarget(draft, route)).toBe(draft);
  });

  it('keeps the common part when the activity changes, drops the parts of the dropped lines', () => {
    const draft = setLinePart(setPart(withLines(route), WHOLE), digging.id, SELF, BETWEEN);
    const next = chooseWorkType(draft, 'installation');
    expect(next.part).toEqual(WHOLE);
    expect(next.linePart).toEqual({});
    expect(next.work).toEqual([]);
  });

  it('counts a part as something typed, so leaving asks first', () => {
    expect(hasEntries(startDraft(route))).toBe(false);
    expect(hasEntries(setPart(startDraft(route), WHOLE))).toBe(true);
    expect(hasEntries(setLinePart(startDraft(route), laying.id, SELF, WHOLE))).toBe(true);
  });

  it('sends the part on each works line of a route, never on another element', () => {
    const draft = setLinePart(setPart(withLines(route), WHOLE), digging.id, SELF, BETWEEN);
    const input = {
      clientOpId: id(500),
      capturedAt: '2026-12-26T08:00:00Z',
      designRevisionId: id(600),
    };
    const photos = [
      {
        photoId: id(700),
        requirementKey: 'general',
        fileUri: 'file://p.jpg',
        sha256: 'a'.repeat(64),
        sizeBytes: 10,
        takenAt: '2026-12-26T08:00:00Z',
        gps: null,
      },
    ];
    const op = buildRecordOp({ ...draft, photos, step: 'review' }, input, []);
    const byItem = new Map(op.payload.lines.map((line) => [line.workOrderItemId, line.part]));
    expect(byItem.get(laying.id)).toEqual(WHOLE);
    expect(byItem.get(digging.id)).toEqual(BETWEEN);
    const onBox = buildRecordOp(
      { ...setPart(withLines(box), WHOLE), photos, step: 'review' },
      input,
      [],
    );
    expect(onBox.payload.lines.every((line) => line.part === undefined || line.part === null)).toBe(
      true,
    );
  });
});

describe('the part picker model (ADR-097)', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];

  it('offers one place first where every line sits at one place', () => {
    expect(offeredPartKinds([item(3, 'connector', 'كونيكتور')])).toEqual([
      'point',
      'whole',
      'between',
    ]);
    expect(offeredPartKinds([laying])).toEqual(['whole', 'between']);
    expect(offeredPartKinds([item(3, 'connector', 'كونيكتور'), laying])).toEqual([
      'whole',
      'between',
    ]);
  });

  it('marks a part with the first and the last tap, snapped to the route', () => {
    const first = tapPart(line, 'between', NO_PROGRESS, { x: 10, y: 3 }, 0.5);
    expect(first.part).toBeNull();
    expect(first.progress.first).toEqual([10, 0]);
    const last = tapPart(line, 'between', first.progress, { x: 60, y: -2 }, 0.5);
    expect(last.part).toEqual({ kind: 'between', from: [10, 0], to: [60, 0] });
    expect(last.problem).toBeNull();
  });

  it('marks one place with one tap', () => {
    const outcome = tapPart(line, 'point', NO_PROGRESS, { x: 50, y: 1 }, 0.5);
    expect(outcome.part).toEqual({ kind: 'point', at: [50, 0] });
  });

  it('refuses a tap off the route (24 px at the present zoom) and keeps what was marked', () => {
    // 24 px × 0.5 m = 12 m: 20 m away is too far, 10 m is not.
    const far = tapPart(line, 'between', { first: [10, 0] }, { x: 50, y: 20 }, 0.5);
    expect(far.problem).toBe('tooFar');
    expect(far.progress.first).toEqual([10, 0]);
    expect(tapPart(line, 'point', NO_PROGRESS, { x: 50, y: 10 }, 0.5).part).not.toBeNull();
    // Zoomed out the same finger reaches farther: 24 px × 2 m = 48 m.
    expect(tapPart(line, 'point', NO_PROGRESS, { x: 50, y: 40 }, 2).part).not.toBeNull();
  });

  it('refuses the same point twice', () => {
    const same = tapPart(line, 'between', { first: [10, 0] }, { x: 10.2, y: 1 }, 0.5);
    expect(same.problem).toBe('samePoint');
    expect(same.part).toBeNull();
    expect(same.progress.first).toEqual([10, 0]);
  });

  it('shows the part on the route without a stored state, its length for information only', () => {
    const p = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(shownPartOf(null, route.id, p, null)).toBeNull();
    expect(shownPartOf(null, route.id, p, WHOLE)).toMatchObject({ ends: [], lengthM: 100 });
    const between = shownPartOf(null, route.id, p, BETWEEN);
    expect(between?.lengthM).toBeCloseTo(50, 6);
    expect(between?.ends).toEqual([
      [10, 0],
      [60, 0],
    ]);
    expect(shownPartOf(null, route.id, p, POINT)).toMatchObject({ points: null, ends: [[50, 0]] });
  });
});
