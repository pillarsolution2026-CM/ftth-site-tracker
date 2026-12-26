import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  MATERIAL_KIND_INFO,
  type CorrectedMaterials,
} from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { BASE_ROWS, lineMaterial, NAMES, NO_DETAILS } from '../testing/fake-line-materials.js';
import {
  inForceProblem,
  isEmptyPlan,
  keptWithoutBox,
  offeredUnder,
  patchCordRefusal,
  planCorrection,
  planRecording,
  sameContent,
  touchesPatchCords,
  type CheckedLine,
} from './installed-materials.js';

const line = (over: Partial<CheckedLine> = {}): CheckedLine => ({
  main: BLOWING_MAIN_GROUP,
  featureType: 'route',
  planning: false,
  hasCabinet: false,
  quantity: '10',
  boxInstall: false,
  ...over,
});
const sent = (name: string, quantity: string, details = {}) => ({
  name,
  quantity,
  details: { ...NO_DETAILS, ...details },
});
const corrected = (
  id: string | null,
  quantity: string,
  name = NAMES.abf,
  details = {},
): CorrectedMaterials[number] => ({ id, ...sent(name, quantity, details) });
const SPLIT = MATERIAL_KIND_INFO.patch_cord.main;

describe('offeredUnder', () => {
  it('offers by the main group and the place, and nothing on planning', () => {
    const kinds = (l: CheckedLine) => [
      ...new Set(offeredUnder(BASE_ROWS, l).map((row) => row.state.kind)),
    ];
    expect(kinds(line())).toEqual(['abf']);
    expect(kinds(line({ main: SPLIT, featureType: 'cabinet' })).sort()).toEqual([
      'cabinet_splitter',
      'patch_cord',
    ]);
    expect(kinds(line({ main: SPLIT, featureType: 'box' }))).toEqual(['box_splitter']);
    expect(kinds(line({ main: null }))).toEqual([]);
    expect(kinds(line({ planning: true }))).toEqual([]);
  });
});

describe('planRecording', () => {
  it('freezes the offered row, whatever the spacing of the sent name', () => {
    expect(planRecording(line(), [sent(` ${NAMES.abf} `, '10')], BASE_ROWS)).toEqual({
      added: [
        expect.objectContaining({
          name: NAMES.abf,
          kind: 'abf',
          main: BLOWING_MAIN_GROUP,
          quantity: '10',
          details: NO_DETAILS,
        }),
      ],
    });
  });

  it('refuses with the index of the material', () => {
    const problem = (l: CheckedLine, ...materials: ReturnType<typeof sent>[]) =>
      planRecording(l, materials, BASE_ROWS);
    expect(problem(line(), sent(NAMES.abf, '10'), sent('x', '1'))).toEqual({
      refusal: { problem: 'MATERIAL_NOT_OFFERED', details: { index: '1', name: 'x' } },
    });
    expect(problem(line({ planning: true }), sent(NAMES.abf, '10'))).toMatchObject({
      refusal: { problem: 'MATERIAL_NOT_OFFERED' },
    });
    expect(
      problem(
        line({ main: MATERIAL_KIND_INFO.bundle.main, hasCabinet: true }),
        sent(NAMES.bundle, '1'),
      ),
    ).toEqual({
      refusal: {
        problem: 'MATERIAL_DETAIL_INVALID',
        details: { index: '0', key: 'bundleNo', problem: 'required' },
      },
    });
    expect(problem(line(), sent(NAMES.abf, '10', { drumStart: '5', drumEnd: '14' }))).toEqual({
      refusal: {
        problem: 'DRUM_MISMATCH',
        details: { index: '0', drumLength: '9', quantity: '10' },
      },
    });
    expect(problem(line(), sent(NAMES.abf, '4'), sent(NAMES.abf, '5.9999'))).toEqual({
      refusal: { problem: 'CABLE_MISMATCH', details: { materials: '9.9999', works: '10' } },
    });
  });
});

describe('a cable by the capacity of its line (ADR-095, owner 2026-12-26)', () => {
  it('refuses a cable outside the capacity the works line names', () => {
    const upTo12 = line({ cores: { min: 2, max: 12 } });
    expect(planRecording(upTo12, [sent('ABF 144', '10')], BASE_ROWS)).toEqual({
      refusal: { problem: 'MATERIAL_NOT_OFFERED', details: { index: '0', name: 'ABF 144' } },
    });
    expect(planRecording(upTo12, [sent('ABF 8', '10')], BASE_ROWS)).toMatchObject({
      added: [expect.objectContaining({ name: 'ABF 8' })],
    });
    expect(
      planRecording(line({ cores: { min: 13, max: 288 } }), [sent('ABF 4', '10')], BASE_ROWS),
    ).toMatchObject({ refusal: { problem: 'MATERIAL_NOT_OFFERED' } });
  });
});

describe('sameContent', () => {
  it('compares facts, not forms', () => {
    const a = { quantity: '3', details: { ...NO_DETAILS, drumStart: '1', drumEnd: '4' } };
    const b = { quantity: '3.00', details: { ...NO_DETAILS, drumStart: '1.0', drumEnd: '4' } };
    expect(sameContent(a, b)).toBe(true);
    for (const details of [
      NO_DETAILS,
      { ...a.details, bundleNo: 1 },
      { ...a.details, tubeColour: 'x' },
      { ...a.details, address: 'x' },
      { ...a.details, drumEnd: '5' },
    ]) {
      expect(sameContent(a, { ...b, details })).toBe(false);
    }
    expect(sameContent(a, { ...b, quantity: '3.0001' })).toBe(false);
  });
});

describe('a line that installs a box (ADR-084)', () => {
  const boxLine = (over: Partial<CheckedLine> = {}) =>
    line({ main: BOX_MAIN_GROUP, featureType: 'box', quantity: '1', boxInstall: true, ...over });
  const box = sent(NAMES.box, '1', { bundleNo: 1, tubeColour: 'أزرق' });
  const refusal = { refusal: { problem: 'BOX_MATERIAL_REQUIRED', details: {} } };

  it('is refused on recording without a box material', () => {
    expect(planRecording(boxLine(), [], BASE_ROWS)).toEqual(refusal);
    expect(planRecording(boxLine(), [sent(NAMES.riser, '1')], BASE_ROWS)).toEqual(refusal);
    expect(planRecording(boxLine(), [sent(NAMES.riser, '1'), box], BASE_ROWS)).toMatchObject({
      added: [{ kind: 'box_riser' }, { kind: 'box' }],
    });
  });

  it('asks nothing when no box is offered under it, or the line installs no box', () => {
    const noBox = BASE_ROWS.filter((row) => row.state.kind !== 'box');
    expect(planRecording(boxLine(), [], noBox)).toEqual({ added: [] });
    expect(planRecording(boxLine({ boxInstall: false }), [], BASE_ROWS)).toEqual({ added: [] });
  });

  it('is refused on a correction that takes the box out', () => {
    const current = [
      lineMaterial('a', { name: NAMES.box, kind: 'box', quantity: '1' }),
      lineMaterial('b', { name: NAMES.riser, kind: 'box_riser', quantity: '1' }),
    ];
    expect(
      planCorrection(boxLine(), current, [corrected('b', '1', NAMES.riser)], BASE_ROWS),
    ).toEqual(refusal);
    expect(keptWithoutBox(boxLine(), current, BASE_ROWS)).toBeNull();
    expect(keptWithoutBox(boxLine(), current.slice(1), BASE_ROWS)).toEqual(refusal.refusal);
    expect(keptWithoutBox(boxLine({ boxInstall: false }), [], BASE_ROWS)).toBeNull();
  });
});

describe('planCorrection', () => {
  const current = [lineMaterial('a', { quantity: '6' }), lineMaterial('b', { quantity: '4' })];

  it('adds, changes, removes and leaves the unchanged alone', () => {
    const result = planCorrection(
      line({ quantity: '9' }),
      current,
      [corrected('a', '6.0', 'anything'), corrected(null, '3')],
      BASE_ROWS,
    );
    expect(result).toEqual({
      plan: {
        added: [expect.objectContaining({ name: NAMES.abf, quantity: '3' })],
        changed: [],
        removed: [current[1]],
      },
    });
    expect(
      planCorrection(
        line({ quantity: '9' }),
        current,
        [corrected('b', '3'), corrected('a', '6')],
        BASE_ROWS,
      ),
    ).toMatchObject({
      plan: { added: [], changed: [{ material: { id: 'b' }, quantity: '3' }], removed: [] },
    });
  });

  it('keeps the recorded kind of a material the list no longer offers', () => {
    const same = [corrected('a', '6', 'x'), corrected('b', '4', 'x')];
    const result = planCorrection(line(), current, same, []);
    expect(result).toEqual({ plan: { added: [], changed: [], removed: [] } });
    expect('plan' in result && isEmptyPlan(result.plan)).toBe(true);
    expect(planCorrection(line(), current, [corrected(null, '10')], [])).toMatchObject({
      refusal: { problem: 'MATERIAL_NOT_OFFERED' },
    });
  });

  it('answers an id that is not of the line before any other problem', () => {
    expect(
      planCorrection(line(), current, [corrected(null, '1', 'x'), corrected('z', '1')], BASE_ROWS),
    ).toEqual({ unknownId: 'z' });
  });

  it('checks every material against the new quantity, unchanged ones too', () => {
    expect(
      planCorrection(
        line({ quantity: '8' }),
        current,
        [corrected('a', '6'), corrected('b', '4')],
        BASE_ROWS,
      ),
    ).toEqual({
      refusal: { problem: 'CABLE_MISMATCH', details: { materials: '10', works: '8' } },
    });
  });

  it('sees a patch cord added, changed or removed', () => {
    const cord = lineMaterial('c', { kind: 'patch_cord' });
    const none = { added: [], changed: [], removed: [] };
    const change = { quantity: '1', details: NO_DETAILS };
    expect(touchesPatchCords(none)).toBe(false);
    expect(touchesPatchCords({ ...none, removed: [cord] })).toBe(true);
    expect(touchesPatchCords({ ...none, changed: [{ ...change, material: cord }] })).toBe(true);
    const abf = lineMaterial('a');
    expect(touchesPatchCords({ ...none, changed: [{ ...change, material: abf }] })).toBe(false);
  });
});

describe('inForceProblem', () => {
  it('checks the drum, then the cable of a blowing line only', () => {
    const drum = lineMaterial('a', {
      quantity: '9',
      details: { ...NO_DETAILS, drumStart: '0', drumEnd: '8' },
    });
    expect(inForceProblem(line(), [lineMaterial('b'), drum])).toEqual({
      problem: 'DRUM_MISMATCH',
      details: { index: '1', drumLength: '8', quantity: '9' },
    });
    expect(inForceProblem(line({ quantity: '8' }), [lineMaterial('b')])).toEqual({
      problem: 'CABLE_MISMATCH',
      details: { materials: '10', works: '8' },
    });
    expect(inForceProblem(line({ quantity: '8', main: 'x' }), [lineMaterial('b')])).toBeNull();
    expect(inForceProblem(line({ quantity: '8' }), [])).toBeNull();
    expect(inForceProblem(line(), [lineMaterial('b')])).toBeNull();
  });
});

describe('patchCordRefusal', () => {
  it('refuses below one per splitter and box, with at least one recorded', () => {
    expect(patchCordRefusal({ splitters: '2', boxes: 3, recorded: '4.5' })).toEqual({
      problem: 'PATCH_CORDS_BELOW_MIN',
      details: { minimum: '5', recorded: '4.5' },
    });
    expect(patchCordRefusal({ splitters: '2', boxes: 3, recorded: '5' })).toBeNull();
    expect(patchCordRefusal({ splitters: '2', boxes: 3, recorded: '0' })).toBeNull();
  });
});
