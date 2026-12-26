import { describe, expect, it } from 'vitest';
import type { CatalogItem, SyncOp } from '../execution/sync.schemas.js';
import { at, between, id, record, secondary, WHOLE } from './__fixtures__/drawing-scene.js';
import { buildDrawingState } from './drawing-state.js';
import {
  executedStretches,
  partShape,
  routeLineOf,
  sitsAtOnePlace,
  snapToRoute,
} from './part-picker.js';
import { withUnsent, type UnsentCatalog } from './unsent-work.js';

const contractor = (name: string, scope: string | null): CatalogItem['contractors'][number] => ({
  contractorLineId: id(`contractor-${name}`),
  contractorId: id(name),
  contractorName: name,
  scope,
  quantity: '100',
  recordedQuantity: '0',
  registeredOn: null,
});
const catalog: UnsentCatalog = {
  items: [
    {
      id: id('item-seven'),
      description: 'باندل 7',
      unit: 'م.ط',
      group: { main: 'بنادل', sub: '7 انبوبة' },
      contractors: [],
    },
    {
      id: id('item-box'),
      description: 'تركيب بوكس',
      unit: 'عدد',
      group: { main: 'BOX', sub: null },
      contractors: [contractor('أ', 'تركيب البوكس'), contractor('ب', 'لحام البوكس')],
    },
  ],
  materials: [
    {
      name: 'ABF 4C',
      unit: 'م',
      state: { kind: 'abf', specs: { cores: '4' }, main: null, place: null, source: 'rule' },
    },
  ],
};

const when = '2026-12-26T11:00:00.000Z';
const recording = (
  feature: string,
  line: Partial<Extract<SyncOp, { kind: 'execution_update.record' }>['payload']['lines'][number]>,
): SyncOp => ({
  kind: 'execution_update.record',
  clientOpId: id(`op-${feature}`),
  capturedAt: when,
  payload: {
    featureId: id(feature),
    drawingId: null,
    designRevisionId: id('revision'),
    workType: 'civil',
    lines: [
      {
        workOrderItemId: id('item-seven'),
        quantity: '40',
        role: 'work',
        performer: { kind: 'self' },
        dimensions: null,
        ...line,
      },
    ],
    label: null,
    note: null,
    gps: null,
    photos: [],
    acknowledgedWarnings: [],
    workDate: null,
  },
});
const edit = (payload: Record<string, unknown>): SyncOp =>
  ({
    kind: 'asbuilt_edit.record',
    clientOpId: id(`op-edit-${String(payload.kind)}`),
    capturedAt: when,
    payload: { designRevisionId: id('revision'), note: null, gps: null, ...payload },
  }) as SyncOp;

describe('the drawing with the unsent work of the device', () => {
  it('shows a recorded part at once, not sent yet', () => {
    const source = withUnsent(
      secondary(),
      [recording('A', { part: between([0, 0], [40, 0]) })],
      catalog,
    );
    const drawn = buildDrawingState(source).elements.get(id('A'));
    expect(drawn).toMatchObject({ strong: true, waiting: true, unsent: true });
    expect(drawn?.strongSpans).toEqual([{ fromM: 0, toM: 40, waiting: true }]);
    expect(drawn?.texts[0]?.above).toEqual(['7 Way']);
  });

  it('names the part of a split line, and still asks for the others', () => {
    const op = recording('b1', {
      workOrderItemId: id('item-box'),
      quantity: '1',
      performer: { kind: 'contractor', contractorLineId: id('contractor-أ') },
      materials: [
        {
          name: 'abf 4c',
          quantity: '495',
          details: {
            drumStart: null,
            drumEnd: null,
            bundleNo: null,
            tubeColour: null,
            address: null,
          },
        },
      ],
    });
    const source = withUnsent(secondary(), [op], catalog);
    expect(source.work[0]).toMatchObject({ unit: 'عدد', materials: [{ kind: 'abf', unit: 'م' }] });
    expect(source.splitItems[0]?.scopes).toHaveLength(2);
    const box = buildDrawingState(source).paths.get(id('b1'))?.installation;
    expect(box?.steps.find((step) => step.step === 'BOX')?.look).toBe('open');
  });

  it('puts a new element on its layer, named by the nearest cabinet', () => {
    const base = secondary();
    base.layers = [{ layer: 'KW-BOX', type: 'box', ways: null, kind: 'wall', status: 'new' }];
    const add = edit({
      kind: 'add_symbol',
      featureId: id('new-box'),
      featureType: 'box',
      geometry: at(95, 101),
      label: '14',
      layer: 'KW-BOX',
    });
    const state = buildDrawingState(withUnsent(base, [add], catalog));
    expect(state.elements.get(id('new-box'))).toMatchObject({
      code: '1-4/14',
      kind: 'wall',
      added: true,
      waiting: true,
    });
    // An element drawn on another drawing is not here.
    const other = edit({
      kind: 'add_symbol',
      featureId: id('other-box'),
      featureType: 'box',
      geometry: at(95, 101),
      label: '15',
      layer: null,
      designRevisionId: id('other-revision'),
    });
    expect(withUnsent(base, [other], catalog).elements).toHaveLength(base.elements.length);
  });

  it('shows a cancel as waiting, and the last tick wins', () => {
    const cancel = edit({ kind: 'cancel', featureId: id('s2'), baseVersion: 0 });
    const tick = (finished: boolean): SyncOp => ({
      kind: 'element_state.set',
      clientOpId: id(`tick-${finished}`),
      capturedAt: when,
      payload: {
        featureId: id('s1'),
        designRevisionId: id('revision'),
        stage: 'civil',
        finished: false,
        sharedDig: finished,
      },
    });
    const source = withUnsent(secondary(), [cancel, tick(false), tick(true)], catalog);
    expect(buildDrawingState(source).elements.get(id('s2'))?.cancelled).toBe('waiting');
    expect(source.ticks).toMatchObject([{ sharedDig: true }]);
  });

  it('a correction changes the returned line in place', () => {
    const base = secondary();
    record(base, 'A', 'seven', '41', between([0, 0], [40, 0]), { status: 'returned' });
    const correct: SyncOp = {
      kind: 'execution_line.correct',
      clientOpId: id('op-correct'),
      capturedAt: when,
      payload: {
        updateId: '1',
        lineNo: 1,
        quantity: '52',
        dimensions: null,
        note: null,
        materials: null,
        odfPorts: null,
        part: between([0, 0], [50, 0]),
        expectedDecisionCount: 1,
      },
    };
    expect(withUnsent(base, [correct], catalog).work).toMatchObject([
      { quantity: '52', status: 'pending', unsent: true, part: between([0, 0], [50, 0]) },
    ]);
  });

  it('nothing unsent gives the same drawing', () => {
    const base = secondary();
    expect(withUnsent(base, [], catalog)).toBe(base);
  });
});

describe('marking the executed part', () => {
  it('shows a bundle from the cabinet, with the stretch it shares', () => {
    const state = buildDrawingState(secondary());
    expect(routeLineOf(state, id('B'))).toEqual([
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 100 },
    ]);
    expect(routeLineOf(state, id('b1'))).toBeNull();
    expect(partShape(state, id('B'), WHOLE)).toMatchObject({ lengthM: 160, ends: [] });
  });

  it('takes a tap near the route only, and measures between two', () => {
    const state = buildDrawingState(secondary());
    const line = routeLineOf(state, id('B')) as { x: number; y: number }[];
    expect(snapToRoute(line, { x: 30.12345, y: 1.2 }, 2)).toEqual([30.123, 0]);
    expect(snapToRoute(line, { x: 30, y: 5 }, 2)).toBeNull();
    expect(partShape(state, id('B'), between([30, 0], [60, 40]))).toEqual({
      points: [
        [30, 0],
        [60, 0],
        [60, 40],
      ],
      ends: [
        [30, 0],
        [60, 40],
      ],
      lengthM: 70,
    });
    expect(partShape(state, id('B'), { kind: 'point', at: [61, 40] })).toEqual({
      points: null,
      ends: [[60, 40]],
      lengthM: 0,
    });
  });

  it('shows what is recorded already for the same line of the work order', () => {
    const base = secondary();
    record(base, 'B', 'dig', '80', between([50, 0], [60, 30]));
    const state = buildDrawingState(base);
    expect(executedStretches(state, id('B'), id('item-dig'))).toEqual([
      [
        [50, 0],
        [60, 0],
      ],
      [
        [60, 30],
        [60, 0],
      ],
    ]);
    expect(executedStretches(state, id('B'), id('item-seven'))).toEqual([]);
  });

  it('a connector and the end caps sit at one place', () => {
    const item = (main: string) => ({ group: { main, sub: null }, description: null });
    expect(['كونيكتور', 'طبات', 'حفر'].map((main) => sitsAtOnePlace(item(main)))).toEqual([
      true,
      true,
      false,
    ]);
  });
});
