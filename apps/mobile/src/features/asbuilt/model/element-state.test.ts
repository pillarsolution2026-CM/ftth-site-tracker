import {
  buildDrawingState,
  type DrawingElement,
  type DrawingStateSource,
  type RecordedWork,
} from '@ftth/shared';
import {
  buildDataOp,
  buildSharedDigOp,
  buildTickOp,
  changesOf,
  dataActionsOf,
  dataVersionOf,
  leftOf,
  stagesOfElement,
  tickChoices,
} from './element-state';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ROUTE = id(1);
const REVISION = id(2);
const element = (more: Partial<DrawingElement>): DrawingElement => ({
  id: ROUTE,
  type: 'route',
  origin: 'design',
  pendingAdd: false,
  removed: false,
  code: null,
  layer: '0',
  geometry: {
    type: 'LineString',
    coordinates: [
      [0, 0],
      [400, 0],
    ],
  },
  area: null,
  lengthM: '400',
  status: 'new',
  kind: null,
  cabinet: null,
  ways: 7,
  ductSize: null,
  writtenLengthM: null,
  spares: null,
  cableCores: null,
  cableLengthM: null,
  handles: [],
  textHandles: [],
  ...more,
});
const line = (main: string, sub: string, quantity: string, over: Partial<RecordedWork>) =>
  ({
    key: `${main}:1`,
    featureId: ROUTE,
    workOrderItemId: id(10 + main.length),
    status: 'approved',
    unsent: false,
    workType: 'civil',
    group: { main, sub },
    description: main,
    unit: 'م.ط',
    quantity,
    dimensions: null,
    part: { kind: 'whole' },
    scope: null,
    materials: [],
    ...over,
  }) satisfies RecordedWork;
const source = (more: Partial<DrawingStateSource> = {}): DrawingStateSource => ({
  serverTime: '2026-12-26T10:00:00.000Z',
  drawing: { drawingId: id(3), siteId: null, siteName: null, kind: 'general', ordinal: 1 },
  revision: { id: REVISION, revNo: 1 },
  crsEpsg: 32636,
  elements: [element({}), element({ id: id(4), type: 'box', code: '1-4/1' })],
  approved: [],
  pending: [],
  work: [],
  splitItems: [],
  ticks: [],
  numbers: [],
  layers: [],
  ...more,
});
const laid = () => [
  line('بنادل', '7 انبوبة', '300', {}),
  line('حفر', 'ثانوي ت عاديه', '1', {
    dimensions: { lengthM: '300', widthM: '0.35', depthM: '0.7' },
  }),
];
const input = {
  clientOpId: id(90),
  capturedAt: '2026-12-26T11:00:00Z',
  designRevisionId: REVISION,
};

describe('what is left (ADR-097)', () => {
  it('counts metres for laying and digging, pieces for end caps, nothing else', () => {
    expect(leftOf({ step: 'BUNDLE_LAYING', left: '12.5' })).toEqual({
      key: 'builtDrawing.check.leftMetres',
      value: '12.5',
    });
    expect(leftOf({ step: 'END_CAPS', left: '2' })).toEqual({
      key: 'builtDrawing.check.leftCount',
      value: '2',
    });
    expect(leftOf({ step: 'CONNECTOR', left: null })).toBeNull();
    expect(leftOf({ step: 'TICK_CIVIL', left: '3' })).toBeNull();
  });

  it('reads the stages of a box from its way, else the element’s own', () => {
    const state = buildDrawingState(source());
    expect(stagesOfElement(state, ROUTE).civil?.steps.map((s) => s.step)).toContain('TICK_CIVIL');
    expect(stagesOfElement(state, id(999))).toEqual({ civil: null, installation: null });
  });
});

describe('«هل اكتمل؟»', () => {
  it('is offered with the button waiting until only the tick is left', () => {
    expect(tickChoices(buildDrawingState(source()), ROUTE)[0]).toEqual({
      stage: 'civil',
      finished: false,
      ready: false,
    });
    const ready = buildDrawingState(source({ work: laid() }));
    expect(tickChoices(ready, ROUTE)[0]).toEqual({ stage: 'civil', finished: false, ready: true });
  });

  it('says finished once the tick is in force, and can be taken back', () => {
    const done = buildDrawingState(
      source({
        work: laid(),
        ticks: [
          {
            featureId: ROUTE,
            stage: 'civil',
            finished: true,
            sharedDig: false,
            byName: '',
            at: input.capturedAt,
          },
        ],
      }),
    );
    expect(tickChoices(done, ROUTE)[0]).toMatchObject({ stage: 'civil', finished: true });
  });

  it('queues one element_state.set with the right payload', () => {
    const op = buildTickOp(input, { featureId: ROUTE, stage: 'civil', finished: true });
    expect(op).toEqual({
      kind: 'element_state.set',
      clientOpId: input.clientOpId,
      capturedAt: input.capturedAt,
      payload: {
        featureId: ROUTE,
        designRevisionId: REVISION,
        stage: 'civil',
        finished: true,
        sharedDig: false,
      },
    });
    expect(
      buildTickOp(input, { featureId: ROUTE, stage: 'installation', finished: false }).payload,
    ).toMatchObject({ stage: 'installation', finished: false });
  });

  it('sends the shared digging with the present civil value, or «not finished»', () => {
    expect(buildSharedDigOp(input, source(), ROUTE, true).payload).toMatchObject({
      stage: 'civil',
      finished: false,
      sharedDig: true,
    });
    const ticked = source({
      ticks: [
        {
          featureId: ROUTE,
          stage: 'civil',
          finished: true,
          sharedDig: false,
          byName: '',
          at: input.capturedAt,
        },
      ],
    });
    expect(buildSharedDigOp(input, ticked, ROUTE, true).payload).toMatchObject({
      finished: true,
      sharedDig: true,
    });
  });
});

describe('«تغيير على العنصر»', () => {
  it('offers cancel and box → ring, and says why not', () => {
    const state = buildDrawingState(source());
    expect(dataActionsOf(state, id(4))).toEqual([
      { action: { kind: 'cancel' }, problem: null },
      { action: { kind: 'convert', to: 'ring' }, problem: null },
    ]);
    const worked = buildDrawingState(
      source({ work: [line('BOX', 'x', '1', { featureId: id(4), workType: 'installation' })] }),
    );
    const [cancel, ring] = dataActionsOf(worked, id(4));
    expect(cancel?.problem).toBe('ELEMENT_HAS_WORK');
    expect(ring?.problem).toBe('BOX_HAS_INSTALLATIONS');
    // A route can be cancelled but never turned into a ring.
    expect(dataActionsOf(state, ROUTE).map((a) => a.action.kind)).toEqual(['cancel']);
  });

  it('offers only the restore for a cancelled element', () => {
    const state = buildDrawingState(
      source({
        approved: [
          {
            featureId: id(4),
            featureType: 'box',
            added: false,
            geometry: { type: 'Point', coordinates: [1, 1] },
            lengthM: null,
            label: null,
            geometryVersion: 0,
            labelVersion: 0,
            dataVersion: 3,
            cancelled: true,
            convertedTo: null,
            changes: null,
            layer: null,
            cabinet: null,
          },
        ],
      }),
    );
    expect(dataActionsOf(state, id(4))).toEqual([{ action: { kind: 'restore' }, problem: null }]);
    expect(tickChoices(state, id(4))).toEqual([]);
  });

  it('sends only the fields that changed', () => {
    const current = { code: '1-4/1', kind: '', status: 'new' as const };
    expect(changesOf(current, { ...current })).toBeNull();
    expect(changesOf(current, { ...current, code: ' 1-4/2 ' })).toEqual({ code: '1-4/2' });
    expect(changesOf(current, { code: '1-4/1', kind: 'HH-II', status: 'existing' })).toEqual({
      kind: 'HH-II',
      status: 'existing',
    });
    // An emptied field is not a change.
    expect(changesOf(current, { ...current, code: '' })).toBeNull();
  });

  it('queues the edit with baseVersion = the approved data version (0 when absent)', () => {
    expect(dataVersionOf(source(), id(4))).toBe(0);
    const op = buildDataOp(
      { ...input, featureId: id(4), baseVersion: 3, note: '  ' },
      { kind: 'change', changes: { code: '1-4/2' } },
    );
    expect(op.payload).toMatchObject({
      kind: 'change',
      featureId: id(4),
      baseVersion: 3,
      note: null,
      changes: { code: '1-4/2' },
    });
    expect(
      buildDataOp(
        { ...input, featureId: id(4), baseVersion: 0, note: 'x' },
        { kind: 'convert', to: 'ring' },
      ).payload,
    ).toMatchObject({ kind: 'convert', to: 'ring', note: 'x' });
    expect(
      buildDataOp({ ...input, featureId: id(4), baseVersion: 1, note: '' }, { kind: 'cancel' })
        .payload,
    ).toMatchObject({ kind: 'cancel', baseVersion: 1 });
    expect(
      buildDataOp({ ...input, featureId: id(4), baseVersion: 1, note: '' }, { kind: 'restore' })
        .payload.kind,
    ).toBe('restore');
  });
});
