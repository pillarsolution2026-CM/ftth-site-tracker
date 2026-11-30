import { describe, expect, it } from 'vitest';
import { BASE_MATERIALS } from './base-materials.js';
import {
  effectiveMaterial,
  MATERIAL_KIND_INFO,
  MaterialChoiceSchema,
  materialNameKey,
  readMaterialName,
} from './material-rules.js';

const BS = '\\';

describe('base list', () => {
  it('reads every name of the owner file, each key once', () => {
    expect(BASE_MATERIALS).toHaveLength(43);
    expect(BASE_MATERIALS.filter((m) => readMaterialName(m.name) === null)).toEqual([]);
    expect(new Set(BASE_MATERIALS.map((m) => materialNameKey(m.name))).size).toBe(43);
  });

  it('gives no two base materials the same kind and specs', () => {
    const seen = BASE_MATERIALS.map((m) => JSON.stringify(readMaterialName(m.name)));
    expect(new Set(seen).size).toBe(43);
  });

  it.each([
    [
      `HDPE Microduct Bundles (1x24Microduct 3.5${BS}7 mm)`,
      'bundle',
      { ways: '24', size: '7/3.5' },
    ],
    [`HDPE Microduct Bundles (1x2Microduct 12${BS}16 mm)`, 'bundle', { ways: '2', size: '16/12' }],
    ['3.5 HDPE Single Microduct', 'single_microduct', { size: '3.5' }],
    ['ABF 144', 'abf', { cores: '144' }],
    [`Gas Block  7${BS}3.5`, 'gas_block', { size: '7/3.5' }],
    ['Joint 36', 'joint', { cores: '36' }],
    ['PLC splitter 1:4 ', 'box_splitter', { splitter: '4' }],
    ['RACK 42U', 'rack', { heightU: '42' }],
    ['باتش كورد 2 متر', 'patch_cord', { lengthM: '2' }],
    ['بوكس فيبر 24 فرعه بسبلتير 1:16', 'box', { capacity: '24', splitter: '16' }],
    ['بوكس فيبر 8 فرعه بدون سبليتر', 'box', { capacity: '8', splitter: '0' }],
    ['طالعة بوكس', 'box_riser', {}],
    [`طبة 16${BS}12`, 'end_cap', { size: '16/12' }],
    ['كابل فيبر 144 فرعه', 'fiber_cable', { cores: '144' }],
    ['كابينة توزيع 22U', 'cabinet', { heightU: '22' }],
    ['مقسم اشارة 1:16 فرعه', 'cabinet_splitter', { splitter: '16' }],
    ['مواسير 110 مم 6 متر', 'pipe', { diameterMm: '110', lengthM: '6' }],
  ])('%s', (name, kind, specs) => {
    expect(readMaterialName(name)).toEqual({ kind, specs });
  });
});

describe('other wordings (certificate materials sheet) and new capacities', () => {
  it.each([
    ['Cabinet 22u', 'cabinet', { heightU: '22' }],
    ['مواسير 55 ملم', 'pipe', { diameterMm: '55' }],
    ['Abf 12 Core', 'abf', { cores: '12' }],
    ['Tradotional cabel 144 F', 'fiber_cable', { cores: '144' }],
    ['Odf 12', 'odf', { cores: '12' }],
    ['طلعة بوكس', 'box_riser', {}],
    ['LGX SP 1:8', 'cabinet_splitter', { splitter: '8' }],
    ['باتش كورد', 'patch_cord', {}],
    ['box 8 with Sp 1:4', 'box', { capacity: '8', splitter: '4' }],
    ['بوكس فيبر 96 فرعة بسبليتر 1:64', 'box', { capacity: '96', splitter: '64' }],
    ['ODF ٢٨٨', 'odf', { cores: '288' }],
  ])('%s', (name, kind, specs) => {
    expect(readMaterialName(name)).toEqual({ kind, specs });
  });

  it('never guesses: a missing spec or an unknown thing is not read', () => {
    for (const name of [
      'بوكس فيبر 24 فرعه',
      'ODF',
      'Gas Block',
      'كابل نحاس 100',
      'مواسير حديد 110 مم',
      'شريط تحذيري',
      '',
    ]) {
      expect(readMaterialName(name)).toBeNull();
    }
  });
});

describe('materialNameKey', () => {
  it('is the same for spaces, letter forms, the splitter typo and the size order', () => {
    expect(materialNameKey('بوكس  فيبر 8 فرعة بسبلتير 1 : 4 ')).toBe(
      materialNameKey('بوكس فيبر 8 فرعه بسبليتر 1:4'),
    );
    expect(materialNameKey(`طبة 3.5${BS}7`)).toBe(materialNameKey('طبه 7/3.5'));
  });

  it('is stable', () => {
    for (const { name } of BASE_MATERIALS) {
      expect(materialNameKey(materialNameKey(name))).toBe(materialNameKey(name));
    }
  });
});

describe('effectiveMaterial and choices', () => {
  it('takes the kind’s works group; a splitter tells its place', () => {
    expect(effectiveMaterial('مقسم اشارة 1:8 فرعه', null)).toMatchObject({
      main: 'مقسم اشارة',
      place: 'cabinet',
      source: 'rule',
    });
    expect(effectiveMaterial('PLC splitter 1:4', null).place).toBe('box');
    expect(effectiveMaterial('شريط', null)).toMatchObject({
      kind: null,
      main: null,
      source: 'none',
    });
  });

  it('lets the admin choice win, with its own group', () => {
    const choice = MaterialChoiceSchema.parse({ kind: 'other', specs: {}, main: 'حفر' });
    expect(effectiveMaterial('ABF 4', choice)).toMatchObject({
      kind: 'other',
      main: 'حفر',
      source: 'manual',
    });
  });

  it('refuses specs that do not fit the kind, and `other` without a group', () => {
    const fits = (choice: unknown) => MaterialChoiceSchema.safeParse(choice).success;
    expect(fits({ kind: 'odf', specs: {}, main: null })).toBe(false);
    expect(fits({ kind: 'odf', specs: { cores: '96', ways: '2' }, main: null })).toBe(false);
    expect(fits({ kind: 'odf', specs: { cores: '96' }, main: null })).toBe(true);
    expect(fits({ kind: 'patch_cord', specs: {}, main: null })).toBe(true);
    expect(fits({ kind: 'other', specs: {}, main: null })).toBe(false);
  });

  it('links every known kind to a works main group', () => {
    for (const [name, info] of Object.entries(MATERIAL_KIND_INFO)) {
      expect(info.main === null).toBe(name === 'other');
    }
  });
});
