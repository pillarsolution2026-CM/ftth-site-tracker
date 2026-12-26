import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  draftOfOffered,
  type CatalogItem,
  type ExecutionUpdate,
  type UpdateLineReview,
} from '@ftth/shared';
import type { OutboxEntry } from '@ftth/sync';
import {
  buildCorrectionOp,
  canCorrect,
  correctionNeedsBox,
  correctionOf,
  correctionProblems,
  correctionRecordsPorts,
  offeredForCorrection,
  quantityOf,
  reviewedLines,
  startCorrection,
  type CorrectionDraft,
} from './line-correction';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = id(1);
const UPDATE = id(2);
const MATERIAL = id(3);

const review = (over: Partial<UpdateLineReview> = {}): UpdateLineReview => ({
  lineNo: 1,
  status: 'returned',
  quantity: '150',
  decisionCount: 1,
  correctionCount: 0,
  reason: 'الكمية أكبر من الطبيعة',
  materials: [],
  odfPorts: [],
  part: null,
  ...over,
});

const update = (lines: ExecutionUpdate['lines'], userId = ME): ExecutionUpdate => ({
  id: UPDATE,
  clientOpId: id(4),
  featureId: id(5),
  featureType: 'box',
  drawingId: null,
  designRevisionId: id(6),
  userId,
  deviceId: id(7),
  workType: 'installation',
  status: 'pending',
  lines,
  label: null,
  note: null,
  capturedAt: '2026-12-01T08:00:00Z',
  workDate: '2026-12-01',
  receivedAt: '2026-12-01T08:00:01Z',
  gpsDistanceM: null,
  flags: [],
  reviewReason: null,
  photos: [],
});

const line = (over: Partial<ExecutionUpdate['lines'][number]> = {}) => ({
  workOrderItemId: id(10),
  quantity: '150',
  role: 'work' as const,
  performer: { kind: 'self' as const },
  dimensions: null,
  part: null,
  review: review(),
  ...over,
});

const ABF_MATERIAL = {
  id: MATERIAL,
  name: 'كابل ABF 24',
  unit: 'م',
  kind: 'abf' as const,
  main: BLOWING_MAIN_GROUP,
  quantity: '150',
  details: { drumStart: null, drumEnd: null, bundleNo: null, tubeColour: null, address: null },
};
const blowing = {
  group: { main: BLOWING_MAIN_GROUP, sub: null },
  description: 'دفع هوائي',
} as Pick<CatalogItem, 'group' | 'description'>;

const outboxCorrection = (expectedDecisionCount: number, state: OutboxEntry['state']) =>
  ({
    clientOpId: id(20),
    op: {
      kind: 'execution_line.correct',
      clientOpId: id(20),
      capturedAt: '2026-12-01T09:00:00Z',
      payload: {
        updateId: UPDATE.toUpperCase(),
        lineNo: 1,
        quantity: '140',
        dimensions: null,
        note: null,
        materials: null,
        expectedDecisionCount,
      },
    },
    state,
    attempts: 0,
    updateId: null,
    rejection: null,
  }) as OutboxEntry;

describe('lines of a pulled update (ADR-071)', () => {
  it('reads only the lines that carry a review (an older server sends none)', () => {
    const bare = { ...line(), review: undefined };
    expect(reviewedLines(update([line(), bare]))).toHaveLength(1);
  });

  it('offers the correction of his own returned line once per return', () => {
    const u = update([line()]);
    const [reviewed] = reviewedLines(u);
    if (!reviewed) throw new Error('no line');
    expect(canCorrect(u, reviewed, ME.toUpperCase(), [])).toBe(true);
    expect(canCorrect(update([line()], id(9)), reviewed, ME, [])).toBe(false);
    const pending = { ...reviewed, review: review({ status: 'pending' }) };
    expect(canCorrect(u, pending, ME, [])).toBe(false);
    // A correction of this return already saved on the phone: not twice.
    expect(canCorrect(u, reviewed, ME, [outboxCorrection(1, 'pending')])).toBe(false);
    expect(correctionOf([outboxCorrection(1, 'applied')], UPDATE, reviewed.review)).not.toBeNull();
    // Refused by the server, or answering an earlier return: it may be corrected again.
    expect(canCorrect(u, reviewed, ME, [outboxCorrection(1, 'rejected')])).toBe(true);
    const returnedAgain = { ...reviewed, review: review({ decisionCount: 3 }) };
    expect(canCorrect(u, returnedAgain, ME, [outboxCorrection(1, 'applied')])).toBe(true);
  });
});

describe('the correction draft (ADR-071)', () => {
  const start = (over: Partial<ExecutionUpdate['lines'][number]> = {}): CorrectionDraft => {
    const u = update([line(over)]);
    const [reviewed] = reviewedLines(u);
    if (!reviewed) throw new Error('no line');
    return startCorrection(u, reviewed);
  };
  const ctx = { item: blowing, hasCabinet: false, needsBox: false };

  it('starts from the quantity in force and the materials in force, ids kept', () => {
    const draft = start({ review: review({ materials: [ABF_MATERIAL] }) });
    expect(draft).toMatchObject({ quantity: '150', decisionCount: 1, dimensions: null });
    expect(draft.materials.map((m) => m.id)).toEqual([MATERIAL]);
  });

  it('takes Arabic digits, refuses zero, and checks the blown cable against the new quantity', () => {
    const draft = start({ review: review({ materials: [ABF_MATERIAL] }) });
    expect(quantityOf({ ...draft, quantity: '١٤٠' })).toBe('140');
    expect(quantityOf({ ...draft, quantity: '.35' })).toBe('0.35');
    expect(quantityOf({ ...draft, quantity: '٫٣٥' })).toBe('0.35');
    expect(
      quantityOf({ ...draft, dimensions: { lengthM: '10', widthM: '.35', depthM: '1' } }),
    ).toBe('3.5');
    expect(correctionProblems({ ...draft, quantity: '0' }, ctx)).toContain('QUANTITY_INVALID');
    expect(correctionProblems({ ...draft, quantity: '140' }, ctx)).toEqual(['MATERIALS']);
    const matching = {
      ...draft,
      quantity: '140',
      materials: draft.materials.map((m) => ({ ...m, quantity: '140' })),
    };
    expect(correctionProblems(matching, ctx)).toEqual([]);
  });

  it('takes the volume of a digging line from its three dimensions', () => {
    const draft = start({ dimensions: { lengthM: '10', widthM: '0.5', depthM: '1' } });
    expect(draft.dimensions).toEqual({ lengthM: '10', widthM: '0.5', depthM: '1' });
    expect(quantityOf({ ...draft, dimensions: { lengthM: '8', widthM: '0.5', depthM: '1' } })).toBe(
      '4',
    );
    expect(
      correctionProblems(
        { ...draft, dimensions: { lengthM: '', widthM: '0.5', depthM: '1' } },
        {
          item: undefined,
          hasCabinet: false,
          needsBox: false,
        },
      ),
    ).toEqual(['DIMENSIONS_INVALID']);
  });

  it('builds the op the server takes: the materials as they should be, the return answered', () => {
    const draft = start({ review: review({ materials: [ABF_MATERIAL] }) });
    const op = buildCorrectionOp(
      {
        ...draft,
        quantity: '140',
        note: '  تم القياس  ',
        materials: draft.materials.map((m) => ({ ...m, quantity: '140' })),
      },
      ctx,
      { clientOpId: id(30), capturedAt: '2026-12-01T10:00:00Z' },
    );
    expect(op).toEqual({
      kind: 'execution_line.correct',
      clientOpId: id(30),
      capturedAt: '2026-12-01T10:00:00Z',
      payload: {
        updateId: UPDATE,
        lineNo: 1,
        quantity: '140',
        dimensions: null,
        note: 'تم القياس',
        materials: [
          {
            id: MATERIAL,
            name: 'كابل ABF 24',
            quantity: '140',
            details: ABF_MATERIAL.details,
          },
        ],
        // ADR-085: a line that records no ports keeps the ones in force.
        odfPorts: null,
        part: null,
        expectedDecisionCount: 1,
      },
    });
  });

  it('offers no materials on a «التخطيط» update', () => {
    const bundle = {
      materials: [
        {
          name: 'كابل ABF 24',
          unit: 'م',
          state: {
            kind: 'abf' as const,
            specs: {},
            main: BLOWING_MAIN_GROUP,
            place: null,
            source: 'rule' as const,
          },
        },
      ],
    };
    expect(offeredForCorrection(bundle, blowing, update([]))).toHaveLength(1);
    expect(
      offeredForCorrection(bundle, blowing, { featureType: null, workType: 'planning' }),
    ).toEqual([]);
  });
});

describe('the correction of a box installation keeps its box (ADR-084)', () => {
  // A BOX line split by part, as the owner's trial contractor sheets split 2-12-4-2.
  const part = (n: number, scope: string) => ({
    contractorLineId: id(300 + n),
    contractorId: id(400 + n),
    contractorName: `contractor ${n}`,
    scope,
    quantity: '10',
    recordedQuantity: '0',
    registeredOn: null,
  });
  const boxLine = {
    group: { main: BOX_MAIN_GROUP, sub: null },
    contractors: [part(1, 'تركيب البوكس'), part(2, 'لحام البوكس')],
  } as Pick<CatalogItem, 'group' | 'contractors'>;
  const BOX = {
    name: 'بوكس 8',
    unit: 'عدد',
    state: {
      kind: 'box' as const,
      specs: {},
      main: BOX_MAIN_GROUP,
      place: null,
      source: 'rule' as const,
    },
  };
  const install = line({
    quantity: '1',
    performer: { kind: 'contractor', contractorLineId: id(301) },
    review: review({ quantity: '1' }),
  });
  const splice = {
    ...install,
    performer: { kind: 'contractor' as const, contractorLineId: id(302) },
  };
  const draftOf = (l: typeof install) => {
    const u = update([l]);
    const [reviewed] = reviewedLines(u);
    if (!reviewed) throw new Error('no line');
    return { u, draft: startCorrection(u, reviewed) };
  };

  it('is blocked until the box is under the line, on the part «تركيب البوكس» only', () => {
    const { u, draft } = draftOf(install);
    const needsBox = correctionNeedsBox(u, install, boxLine, [BOX]);
    expect(needsBox).toBe(true);
    const ctx = { item: boxLine, hasCabinet: true, needsBox };
    expect(correctionProblems(draft, ctx)).toEqual(['MATERIALS']);
    const boxed = {
      ...draft,
      materials: [{ ...draftOfOffered(BOX, '1'), bundleNo: '1', tubeColour: 'أزرق' }],
    };
    expect(correctionProblems(boxed, ctx)).toEqual([]);
    expect(correctionNeedsBox(u, splice, boxLine, [BOX])).toBe(false);
  });

  it('asks nothing with no box in the list or on another element', () => {
    const { u } = draftOf(install);
    expect(correctionNeedsBox(u, install, boxLine, [])).toBe(false);
    expect(correctionNeedsBox({ ...u, featureType: 'cabinet' }, install, boxLine, [BOX])).toBe(
      false,
    );
  });
});

describe('the correction edits the box ports in the cabinet (ADR-085)', () => {
  const part = (n: number, scope: string) => ({
    contractorLineId: id(500 + n),
    contractorId: id(600 + n),
    contractorName: `contractor ${n}`,
    scope,
    quantity: '10',
    recordedQuantity: '0',
    registeredOn: null,
  });
  const boxLine = {
    group: { main: BOX_MAIN_GROUP, sub: null },
    contractors: [part(1, 'تركيب البوكس'), part(2, 'لحام البوكس')],
  } as Pick<CatalogItem, 'group' | 'contractors'>;
  const splice = line({
    quantity: '1',
    performer: { kind: 'contractor', contractorLineId: id(502) },
    review: review({ quantity: '1', odfPorts: [{ odf: 2, cassette: 3, from: 1, to: 4 }] }),
  });
  const install = {
    ...splice,
    performer: { kind: 'contractor' as const, contractorLineId: id(501) },
  };
  const start = (l: typeof splice) => {
    const u = update([l]);
    const [reviewed] = reviewedLines(u);
    if (!reviewed) throw new Error('no line');
    return { u, draft: startCorrection(u, reviewed) };
  };
  const input = { clientOpId: id(30), capturedAt: '2026-12-24T09:00:00Z' };

  it('is on the part «لحام البوكس» only, never on «تركيب البوكس» or «التخطيط»', () => {
    const { u } = start(splice);
    expect(correctionRecordsPorts(u, splice, boxLine)).toBe(true);
    expect(correctionRecordsPorts(u, install, boxLine)).toBe(false);
    expect(correctionRecordsPorts({ ...u, workType: 'planning' }, splice, boxLine)).toBe(false);
    expect(correctionRecordsPorts({ ...u, featureType: 'cabinet' }, splice, boxLine)).toBe(false);
  });

  it('starts from the ports in force and sends them as they should be', () => {
    const { draft } = start(splice);
    expect(draft.odfPorts).toEqual([{ odf: '2', cassette: '3', from: '1', to: '4' }]);
    const ctx = { item: boxLine, hasCabinet: true, needsBox: false, recordsPorts: true };
    const wrong = { ...draft, odfPorts: [{ odf: '2', cassette: '3', from: '6', to: '٥' }] };
    expect(correctionProblems(wrong, ctx)).toEqual(['ODF_PORTS']);
    const moved = { ...draft, odfPorts: [{ odf: '٢', cassette: '٣', from: '5', to: '8' }] };
    expect(correctionProblems(moved, ctx)).toEqual([]);
    expect(buildCorrectionOp(moved, ctx, input).payload.odfPorts).toEqual([
      { odf: 2, cassette: 3, from: 5, to: 8 },
    ]);
    // Every row cleared: the ports are removed.
    const cleared = { ...draft, odfPorts: [{ odf: '', cassette: '', from: '', to: '' }] };
    expect(buildCorrectionOp(cleared, ctx, input).payload.odfPorts).toEqual([]);
  });

  it('keeps the ports in force on a line that does not record them', () => {
    const { draft } = start(splice);
    const ctx = { item: boxLine, hasCabinet: true, needsBox: false };
    expect(buildCorrectionOp(draft, ctx, input).payload.odfPorts).toBeNull();
  });
});
