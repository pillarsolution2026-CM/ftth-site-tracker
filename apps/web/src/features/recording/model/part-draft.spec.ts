import { describe, expect, it } from 'vitest';
import type { LinePart } from '@ftth/shared';
import { CABINET, FIX, ITEM_BLOW, ITEM_PIPE, ROUTE, makeBundle, must } from '../testing/fixtures';
import { draftOfEntry } from './entry-edit';
import { mapFeatures } from './map-model';
import {
  draftTakesPart,
  linesWithoutPart,
  partOfLine,
  samePart,
  setCommonPart,
  setLinePart,
  shareCommonPart,
} from './part-draft';
import { addLine, chooseFeature, chooseWorkType, emptyDraft, patchLine } from './recording-draft';
import { buildRecordOp, recordingProblems } from './recording-rules';

const bundle = makeBundle();
const features = mapFeatures(bundle.features, []);
const route = must(features.find((f) => f.id === ROUTE));
const cabinet = must(features.find((f) => f.id === CABINET));
const item = (id: string) => must(bundle.catalog.find((c) => c.id === id));

const WHOLE: LinePart = { kind: 'whole' };
const BETWEEN: LinePart = { kind: 'between', from: [500010, 3300000], to: [500040, 3300000] };
const PLACE: LinePart = { kind: 'point', at: [500070, 3300000] };

const KEY_PIPE = `${ITEM_PIPE}:self`;
const KEY_BLOW = `${ITEM_BLOW}:self`;

/** Two civil lines on the route, quantities typed. */
function twoLines() {
  let d = chooseWorkType(chooseFeature(emptyDraft(), { id: ROUTE, code: 'R-100' }), 'civil');
  d = addLine(d, item(ITEM_PIPE), { kind: 'self' });
  d = addLine(d, item(ITEM_BLOW), { kind: 'self' });
  d = patchLine(d, KEY_PIPE, { quantity: '5' });
  return patchLine(d, KEY_BLOW, { quantity: '6' });
}

const input = (draft: ReturnType<typeof twoLines>, feature = route) => ({
  draft,
  bundle,
  drawingId: '3f8fad5b-d9cb-469f-a165-70867728950a',
  feature,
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
  clientOpId: '0b8fad5b-d9cb-469f-a165-0000000000a0',
  capturedAt: new Date('2026-12-01T09:00:00.000Z'),
  warnings: [],
  newId: () => '0b8fad5b-d9cb-469f-a165-0000000000a1',
});

const problemsOf = (draft: ReturnType<typeof twoLines>, feature = route) =>
  recordingProblems(draft, {
    bundle,
    feature,
    today: '2026-12-01',
    unsyncedByContractorLine: {},
    photoCount: 1,
    photosMissing: 0,
  });

describe('the executed part of a draft (ADR-097)', () => {
  it('is asked on the works lines of a route only', () => {
    const onRoute = twoLines();
    expect(draftTakesPart(onRoute, 'route')).toBe(true);
    expect(draftTakesPart(onRoute, 'cabinet')).toBe(false);
    expect(draftTakesPart({ ...onRoute, workType: 'planning' }, 'route')).toBe(false);
    expect(draftTakesPart({ ...onRoute, target: { kind: 'planning' } }, 'route')).toBe(false);
  });

  it('one common part serves every line that has none of its own', () => {
    const d = setCommonPart(twoLines(), BETWEEN);
    expect(d.lines.map((line) => partOfLine(d, line))).toEqual([BETWEEN, BETWEEN]);
    expect(linesWithoutPart(d)).toEqual([]);
  });

  it('a line may have another part, and goes back to the common one', () => {
    let d = setCommonPart(twoLines(), WHOLE);
    d = setLinePart(d, KEY_BLOW, PLACE);
    expect(partOfLine(d, must(d.lines.find((l) => l.key === KEY_BLOW)))).toEqual(PLACE);
    expect(partOfLine(d, must(d.lines.find((l) => l.key === KEY_PIPE)))).toEqual(WHOLE);
    d = shareCommonPart(d, KEY_BLOW);
    expect(partOfLine(d, must(d.lines.find((l) => l.key === KEY_BLOW)))).toEqual(WHOLE);
  });

  it('blocks the save with PART_REQUIRED on each line that has no part', () => {
    const d = twoLines();
    expect(problemsOf(d).filter((p) => p.code === 'PART_REQUIRED')).toEqual([
      { code: 'PART_REQUIRED', lineKey: KEY_PIPE },
      { code: 'PART_REQUIRED', lineKey: KEY_BLOW },
    ]);
    // A line with its own part is not asked again; the other still is.
    const own = setLinePart(d, KEY_PIPE, WHOLE);
    expect(problemsOf(own).filter((p) => p.code === 'PART_REQUIRED')).toEqual([
      { code: 'PART_REQUIRED', lineKey: KEY_BLOW },
    ]);
    const done = setCommonPart(own, BETWEEN);
    expect(problemsOf(done).some((p) => p.code === 'PART_REQUIRED')).toBe(false);
  });

  it('asks nothing on an element that is not a route', () => {
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: CABINET, code: 'CAB-1' }), 'civil');
    d = addLine(d, item(ITEM_PIPE), { kind: 'self' });
    d = patchLine(d, KEY_PIPE, { quantity: '5' });
    expect(problemsOf(d, cabinet).some((p) => p.code === 'PART_REQUIRED')).toBe(false);
  });

  it('is cleared when the element changes, and kept when only the activity does', () => {
    const d = setCommonPart(twoLines(), WHOLE);
    expect(chooseFeature(d, { id: CABINET, code: 'CAB-1' }).part).toBeNull();
    expect(chooseWorkType(d, 'installation').part).toEqual(WHOLE);
  });

  it('goes into lines[].part of the operation, one per line', () => {
    const d = setLinePart(setCommonPart(twoLines(), BETWEEN), KEY_BLOW, PLACE);
    const op = buildRecordOp(input(d));
    expect(op.payload.lines.map((line) => line.part)).toEqual([BETWEEN, PLACE]);
    // The typed quantity is untouched by the length of the part.
    expect(op.payload.lines.map((line) => line.quantity)).toEqual(['5', '6']);
  });

  it('sends no part on an element that is not a route', () => {
    let d = chooseWorkType(chooseFeature(emptyDraft(), { id: CABINET, code: 'CAB-1' }), 'civil');
    d = patchLine(addLine(d, item(ITEM_PIPE), { kind: 'self' }), KEY_PIPE, { quantity: '5' });
    const op = buildRecordOp(input(setCommonPart(d, WHOLE), cabinet));
    expect(op.payload.lines[0]?.part).toBeUndefined();
  });

  it('a refused entry opened for editing gets its parts back, line by line', () => {
    const d = setLinePart(setCommonPart(twoLines(), BETWEEN), KEY_BLOW, PLACE);
    const op = buildRecordOp(input(d));
    const back = draftOfEntry({ op }, bundle);
    expect(back.lines.map((line) => partOfLine(back, line))).toEqual([BETWEEN, PLACE]);
  });

  it('compares two parts by their marks', () => {
    expect(samePart(BETWEEN, { ...BETWEEN })).toBe(true);
    expect(samePart(BETWEEN, PLACE)).toBe(false);
    expect(samePart(null, null)).toBe(true);
    expect(samePart(WHOLE, null)).toBe(false);
  });
});
