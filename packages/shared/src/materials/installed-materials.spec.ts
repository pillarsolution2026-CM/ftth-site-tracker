import { describe, expect, it } from 'vitest';
import { effectiveMaterial, type MaterialKind } from './material-rules.js';
import {
  BLOWING_MAIN_GROUP,
  cableMismatch,
  coreRangeOfLine,
  CorrectedMaterialsSchema,
  detailProblem,
  drumLength,
  drumMismatch,
  lineMaterialsProblem,
  materialDetailRule,
  MaterialDetailsSchema,
  missingPatchCords,
  offeredForLine,
  sumQuantities,
  TUBE_COLOURS,
} from './installed-materials.js';

const none = MaterialDetailsSchema.parse({});
const cable = (quantity: string, drumStart: string | null = null, drumEnd: string | null = null) =>
  ({ kind: 'abf', quantity, details: { drumStart, drumEnd } }) as const;

describe('exact quantities', () => {
  it('sums without floats', () => {
    expect(sumQuantities(['0.1', '0.2'])).toBe('0.3');
    expect(sumQuantities([])).toBe('0');
    expect(sumQuantities(['99999999999999.9999', '0.0001'])).toBe('100000000000000');
  });
  it('takes the drum difference in both directions', () => {
    expect(drumLength('1', '312.5')).toBe('311.5');
    expect(drumLength('4000', '3688')).toBe('312');
  });
});

describe('checks', () => {
  it('compares the drum only when entered, exactly', () => {
    expect(drumMismatch(cable('312'))).toBeNull();
    expect(drumMismatch(cable('312.0', '4000', '3688'))).toBeNull();
    expect(drumMismatch(cable('312.0001', '4000', '3688'))).toBe('312');
  });
  it('compares the blown cable of a blowing line with its quantity, no tolerance', () => {
    const line = (quantity: string, main: string | null = BLOWING_MAIN_GROUP) => ({
      main,
      quantity,
    });
    expect(cableMismatch(line('150.50'), [cable('100'), cable('50.5')])).toBeNull();
    expect(cableMismatch(line('100.0001'), [cable('100')])).toEqual({
      materials: '100',
      works: '100.0001',
    });
    expect(cableMismatch(line('100'), [])).toBeNull();
    expect(cableMismatch(line('100', 'بنادل'), [cable('1')])).toBeNull();
  });
  it('asks for one patch cord per LGX and per box; more is fine', () => {
    expect(missingPatchCords({ splitters: '5', boxes: 31, recorded: '36' }).missing).toBe('0');
    expect(missingPatchCords({ splitters: '5', boxes: 31, recorded: '41' })).toEqual({
      minimum: '36',
      missing: '0',
    });
    expect(missingPatchCords({ splitters: '3', boxes: 22, recorded: '20' })).toEqual({
      minimum: '25',
      missing: '5',
    });
  });
});

describe('details', () => {
  it('asks for what each kind needs', () => {
    expect(materialDetailRule('bundle', true).required).toEqual(['bundleNo']);
    expect(materialDetailRule('bundle', false).required).toEqual([]);
    expect(materialDetailRule('box', true).required).toEqual(['bundleNo', 'tubeColour']);
    expect(materialDetailRule('odf', true)).toEqual({ allowed: [], required: [] });
    expect(detailProblem(materialDetailRule('box', true), { ...none, bundleNo: 1 })).toEqual({
      key: 'tubeColour',
      problem: 'required',
    });
    expect(detailProblem(materialDetailRule('odf', true), { ...none, address: 'x' })).toEqual({
      key: 'address',
      problem: 'not_allowed',
    });
  });
  it('refuses half a drum reading, a zero quantity and a repeated material', () => {
    expect(MaterialDetailsSchema.safeParse({ drumStart: '1' }).success).toBe(false);
    const line = { id: '7f1c2c3e-5b1a-4a57-9d0e-0d6f4d1f0a01', name: 'ABF 4', quantity: '1' };
    const fits = (lines: unknown[]) => CorrectedMaterialsSchema.safeParse(lines).success;
    expect(fits([line])).toBe(true);
    expect(fits([line, line])).toBe(false);
    expect(fits([{ ...line, quantity: '0.0' }])).toBe(false);
  });
});

describe('a works line', () => {
  const blowing = { main: BLOWING_MAIN_GROUP, quantity: '312', hasCabinet: true };
  const abf = { name: 'ABF 4', quantity: '312', details: none };
  const problem = (
    material: typeof abf,
    line: typeof blowing = blowing,
    kind: MaterialKind | null = 'abf',
  ) => lineMaterialsProblem(line, [material], () => kind);

  it('offers the materials of its main group and place', () => {
    const list = ['ABF 4', 'PLC splitter 1:4', 'مقسم اشارة 1:8 فرعه', 'شريط'].map((name) => ({
      name,
      state: effectiveMaterial(name, null),
    }));
    const names = (main: string | null, feature: string | null) =>
      offeredForLine(list, main, feature).map((row) => row.name);
    expect(names(BLOWING_MAIN_GROUP, 'route')).toEqual(['ABF 4']);
    expect(names('مقسم اشارة', 'box')).toEqual(['PLC splitter 1:4']);
    expect(names('مقسم اشارة', 'cabinet')).toEqual(['مقسم اشارة 1:8 فرعه']);
    expect(names(null, 'box')).toEqual([]);
  });

  it('offers only the cables inside the capacity of its line (owner 2026-12-26, ADR-095)', () => {
    // The two blowing lines of the contract (owner-groups sample) and their sub groups.
    const upTo12 = {
      description: 'تركيب كوابل فيبر يسعات من 2 الي 12 باستخدام تقنية الدفع الهوائي',
      group: { main: BLOWING_MAIN_GROUP, sub: 'لحد 12 فرعة' },
    };
    const above12 = {
      description: 'تركيب كوابل فيبر يسعات أكبر من 12 الي 288 باستخدام تقنية الدفع الهوائي',
      group: { main: BLOWING_MAIN_GROUP, sub: 'أكبر من 12 لحد 288' },
    };
    expect(coreRangeOfLine(upTo12)).toEqual({ min: 2, max: 12 });
    expect(coreRangeOfLine(above12)).toEqual({ min: 13, max: 288 });
    // No range in the description: the sub group says it; Arabic digits too.
    expect(coreRangeOfLine({ description: 'تركيب كوابل', group: { sub: 'لحد ١٢ فرعة' } })).toEqual({
      min: 1,
      max: 12,
    });
    expect(coreRangeOfLine({ description: 'حفر من 1 الي 2 متر', group: null })).toBeNull();
    expect(
      coreRangeOfLine({
        description: 'تركيب كوابل',
        group: { sub: 'أكبر من 12 لحد 288' },
      }),
    ).toEqual({ min: 13, max: 288 });
    expect(coreRangeOfLine({ description: 'تركيب كابينة', group: null })).toBeNull();

    const list = ['ABF 4', 'ABF 8', 'ABF 12', 'ABF 36', 'ABF 144', 'Joint 36'].map((name) => ({
      name,
      state: effectiveMaterial(name, null),
    }));
    const names = (line: typeof upTo12) =>
      offeredForLine(list, BLOWING_MAIN_GROUP, 'route', coreRangeOfLine(line)).map((r) => r.name);
    expect(names(upTo12)).toEqual(['ABF 4', 'ABF 8', 'ABF 12']);
    expect(names(above12)).toEqual(['ABF 36', 'ABF 144']);
    // A line that says no capacity keeps every cable of its group.
    expect(offeredForLine(list, BLOWING_MAIN_GROUP, 'route', null).map((r) => r.name)).toEqual([
      'ABF 4',
      'ABF 8',
      'ABF 12',
      'ABF 36',
      'ABF 144',
    ]);
  });

  it("has the twelve tube colours in the owner's order (2026-12-26)", () => {
    expect(TUBE_COLOURS).toEqual([
      'blue',
      'orange',
      'green',
      'brown',
      'slate',
      'white',
      'red',
      'black',
      'yellow',
      'violet',
      'rose',
      'aqua',
    ]);
  });

  it('gives the first problem of its materials', () => {
    expect(problem(abf)).toBeNull();
    expect(problem(abf, blowing, null)?.problem).toBe('MATERIAL_NOT_OFFERED');
    expect(problem({ ...abf, details: { ...none, address: 'x' } })).toEqual({
      problem: 'MATERIAL_DETAIL_INVALID',
      details: { index: '0', key: 'address', problem: 'not_allowed' },
    });
    expect(problem({ ...abf, details: { ...none, drumStart: '1', drumEnd: '2' } })?.problem).toBe(
      'DRUM_MISMATCH',
    );
    expect(problem({ ...abf, quantity: '311' })).toEqual({
      problem: 'CABLE_MISMATCH',
      details: { materials: '311', works: '312' },
    });
  });
});
