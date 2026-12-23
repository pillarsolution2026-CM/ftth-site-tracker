import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  MATERIAL_KIND_INFO,
  type CorrectedMaterials,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { fakeStore, lineMaterial, NAMES, NO_DETAILS } from '../testing/fake-line-materials.js';
import {
  approvalProblem,
  prepareCorrection,
  prepareRecording,
  storeCorrection,
  storeRecording,
} from './line-materials.js';

const SPLIT = MATERIAL_KIND_INFO.patch_cord.main;
const at = new Date('2026-11-30T10:00:00Z');
const ref = { updateId: 'u', lineNo: 1 };
const material = (name: string, quantity: string) => ({ name, quantity, details: NO_DETAILS });
const counter = () => {
  let n = 0;
  return {
    next: () => {
      n += 1;
      return `new-${n}`;
    },
  };
};
const target = {
  projectId: 'p',
  revisionId: 'r',
  featureId: 'f' as string | null,
  featureType: 'cabinet' as string | null,
  planning: false,
};
const cordLine = (index: number) => ({
  index,
  main: SPLIT,
  quantity: '1',
  materials: [material(NAMES.cord, '2')],
  boxInstall: false,
});

describe('recording', () => {
  it('checks each line against its own quantity and names the line of the problem', async () => {
    const blow = (index: number, quantity: string, cable: string) => ({
      index,
      main: BLOWING_MAIN_GROUP,
      quantity,
      materials: [material(NAMES.abf, cable)],
      boxInstall: false,
    });
    const good = await prepareRecording(fakeStore(), counter(), target, [
      blow(0, '4', '4'),
      blow(2, '6', '6.0'),
    ]);
    expect(good).toMatchObject({
      prepared: {
        saved: [
          { id: 'new-1', lineNo: 1, quantity: '4' },
          { id: 'new-2', lineNo: 3, quantity: '6.0' },
        ],
      },
    });
    // Right in total, wrong per line.
    expect(
      await prepareRecording(fakeStore(), counter(), target, [
        blow(0, '4', '4'),
        blow(2, '6', '5'),
      ]),
    ).toEqual({
      refusal: {
        problem: 'CABLE_MISMATCH',
        details: { materials: '5', works: '6', line: '2' },
      },
    });
  });

  it('offers nothing on a planning update and reads no element for it', async () => {
    const store = fakeStore();
    const result = await prepareRecording(
      store,
      counter(),
      { ...target, featureId: null, featureType: null, planning: true },
      [cordLine(0)],
    );
    expect(result).toEqual({
      refusal: {
        problem: 'MATERIAL_NOT_OFFERED',
        details: { index: '0', name: NAMES.cord, line: '0' },
      },
    });
    expect(store.calls).toEqual(['listOf']);
  });

  it('holds the patch cord minimum only when the op records a cord', async () => {
    const totals = { splitters: '3', boxes: 0, recorded: '2' };
    const input = { projectId: 'p', updateId: 'u', userId: 'w', at };
    const run = async (name: string, context = {}) => {
      const store = fakeStore({ totals, context });
      const planned = await prepareRecording(store, counter(), target, [
        {
          index: 3,
          main: SPLIT,
          quantity: '1',
          materials: [material(name, '2')],
          boxInstall: false,
        },
      ]);
      if (!('prepared' in planned)) throw new Error('refused');
      const refusal = await storeRecording(store, planned.prepared, input);
      expect(store.saves).toMatchObject([{ updateId: 'u', saveNo: 1, versions: [] }]);
      return { refusal, read: store.calls.includes('cabinetTotals') };
    };
    expect(await run(NAMES.cord)).toEqual({
      refusal: {
        problem: 'PATCH_CORDS_BELOW_MIN',
        details: { minimum: '3', recorded: '2', line: '3' },
      },
      read: true,
    });
    expect(await run(NAMES.splitter)).toEqual({ refusal: null, read: false });
    // No cabinet or no site: nothing to count.
    expect(await run(NAMES.cord, { cabinetKey: null })).toEqual({ refusal: null, read: false });
    expect(await run(NAMES.cord, { siteId: null })).toEqual({ refusal: null, read: false });
  });
});

describe('approvalProblem', () => {
  const line = (lineNo: number, quantity: string) => ({
    updateId: 'u',
    lineNo,
    quantity,
    workOrderItemId: 'i',
  });
  it('names the first line whose cable does not fit it', async () => {
    const store = fakeStore({
      current: [lineMaterial('a'), lineMaterial('b', { lineNo: 2, quantity: '3' })],
      mains: { i: BLOWING_MAIN_GROUP },
    });
    expect(await approvalProblem(store, 'p', [line(1, '10'), line(2, '3.0')])).toBeNull();
    expect(await approvalProblem(store, 'p', [line(1, '10'), line(2, '4')])).toEqual({
      updateId: 'u',
      lineNo: 2,
      refusal: { problem: 'CABLE_MISMATCH', details: { materials: '3', works: '4' } },
    });
  });
  it('reads no main group when no cable is recorded', async () => {
    const store = fakeStore({ current: [lineMaterial('a', { kind: 'bundle' })] });
    expect(await approvalProblem(store, 'p', [line(1, '1')])).toBeNull();
    expect(store.calls).toEqual([]);
  });
});

describe('correction', () => {
  const blowing = { main: BLOWING_MAIN_GROUP, featureType: 'route' };
  const run = async (
    store: ReturnType<typeof fakeStore>,
    quantity: string,
    sent: CorrectedMaterials | null,
  ) => {
    const events: DomainEventInput[] = [];
    const prepared = await prepareCorrection(store, 'p', ref, quantity, sent);
    if (!('prepared' in prepared)) return { prepared, events, refusal: null };
    const refusal = await storeCorrection(
      store,
      counter(),
      async (event) => void events.push(event),
      prepared.prepared,
      { ...ref, projectId: 'p', userId: 'w', at },
    );
    return { prepared, events, refusal };
  };

  it('checks the recorded materials again when none are sent', async () => {
    const store = fakeStore({ current: [lineMaterial('a')], context: blowing });
    expect((await run(store, '8', null)).prepared).toEqual({
      refusal: { problem: 'CABLE_MISMATCH', details: { materials: '10', works: '8' } },
    });
    expect(await run(store, '10.00', null)).toMatchObject({ refusal: null, events: [] });
    expect(store.saves).toEqual([]);
  });

  it('reads only the line for a line without materials that installs no box', async () => {
    const store = fakeStore();
    for (const sent of [null, []]) {
      expect(await run(store, '8', sent)).toMatchObject({ refusal: null, events: [] });
    }
    expect([store.calls, store.saves]).toEqual([['lineContext', 'lineContext'], []]);
  });

  it('keeps the box material of a line that installs the box (ADR-084)', async () => {
    // Part names of the owner's trial contractor sheets (line 2-12-4-2).
    const installs = { main: BOX_MAIN_GROUP, featureType: 'box', scope: 'تركيب البوكس' };
    const details = { ...NO_DETAILS, bundleNo: 1, tubeColour: 'أزرق' };
    const boxed = lineMaterial('a', { name: NAMES.box, kind: 'box', quantity: '1', details });
    const refusal = { refusal: { problem: 'BOX_MATERIAL_REQUIRED', details: {} } };
    for (const sent of [null, []]) {
      expect((await run(fakeStore({ context: installs }), '1', sent)).prepared).toEqual(refusal);
    }
    // Taken out by the correction.
    const removed = fakeStore({ current: [boxed], context: installs });
    expect((await run(removed, '1', [])).prepared).toEqual(refusal);
    expect(removed.saves).toEqual([]);
    // Kept, as recorded or sent again.
    for (const sent of [null, [{ id: 'a', name: NAMES.box, quantity: '1', details }]]) {
      const store = fakeStore({ current: [boxed], context: installs });
      expect(await run(store, '1', sent)).toMatchObject({ refusal: null, events: [] });
    }
    // Added by the correction.
    expect(
      await run(fakeStore({ context: installs }), '1', [
        { id: null, name: NAMES.box, quantity: '1', details },
      ]),
    ).toMatchObject({ refusal: null, events: [{ type: expect.any(String) }] });
    // Another part of the line, or another element: nothing asked.
    for (const context of [
      { ...installs, scope: 'لحام البوكس' },
      { ...installs, featureType: 'cabinet' },
    ]) {
      expect(await run(fakeStore({ context }), '1', [])).toMatchObject({ refusal: null });
    }
  });

  it('writes one save and one event for what changed', async () => {
    const store = fakeStore({
      current: [
        lineMaterial('a', { quantity: '6' }),
        lineMaterial('b', { quantity: '3', versionNo: 2 }),
        lineMaterial('c', { quantity: '1' }),
      ],
      context: blowing,
    });
    const { events } = await run(store, '10', [
      { id: 'a', ...material(NAMES.abf, '6') },
      { id: 'b', ...material(NAMES.abf, '2') },
      { id: null, ...material(NAMES.abf, '2') },
    ]);
    expect(store.saves).toMatchObject([
      {
        saveNo: 4,
        added: [{ id: 'new-1', lineNo: 1, quantity: '2' }],
        versions: [
          { material: { id: 'b' }, quantity: '2', removed: false },
          { material: { id: 'c' }, quantity: '1', removed: true },
        ],
      },
    ]);
    const fact = (id: string, quantity: string) => ({
      id,
      name: NAMES.abf,
      quantity,
      details: NO_DETAILS,
    });
    expect(events).toMatchObject([
      {
        entity: 'execution_update',
        entityId: 'u',
        type: 'update_materials.saved',
        payload: {
          updateId: 'u',
          lineNo: 1,
          saveNo: 4,
          added: [fact('new-1', '2')],
          changed: [fact('b', '2')],
          removed: [fact('c', '1')],
        },
      },
    ]);
  });

  it('answers a foreign id, and a cord left below the minimum without its event', async () => {
    const cord = lineMaterial('c', { kind: 'patch_cord', quantity: '5', name: NAMES.cord });
    const store = fakeStore({
      current: [cord],
      context: { main: SPLIT },
      totals: { splitters: '4', boxes: 0, recorded: '3' },
    });
    expect((await run(store, '1', [{ id: 'z', ...material('x', '1') }])).prepared).toEqual({
      unknownId: 'z',
    });
    expect(await run(store, '1', [{ id: 'c', ...material('x', '3') }])).toMatchObject({
      refusal: {
        problem: 'PATCH_CORDS_BELOW_MIN',
        details: { minimum: '4', recorded: '3' },
      },
      events: [],
    });
    // Untouched: not asked for.
    expect((await run(store, '1', [{ id: 'c', ...material('x', '5') }])).refusal).toBeNull();
  });
});
