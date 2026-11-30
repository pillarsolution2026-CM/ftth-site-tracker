import { BASE_MATERIALS, MaterialChoiceSchema, materialNameKey } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import {
  buildBaseList,
  buildRows,
  isInBaseList,
  knownMains,
  type BaseChange,
  type ChoiceMap,
} from './materials-lists.js';

const baseAt = (index: number) => {
  const entry = BASE_MATERIALS[index];
  if (!entry) throw new Error('no such base material');
  return entry;
};
let seq = 0;
const change = (name: string, unit: string, active: boolean): BaseChange => ({
  seq: (seq += 1),
  key: materialNameKey(name),
  name,
  unit,
  active,
});

describe('base list', () => {
  it('is the system list when nothing changed', () => {
    const list = buildBaseList([]);
    expect(list).toHaveLength(BASE_MATERIALS.length);
    expect(list).toHaveLength(43);
    expect(new Set(list.map((entry) => entry.key)).size).toBe(43);
  });

  it('puts additions last in the order they were last added', () => {
    const list = buildBaseList([
      change('Item B', 'عدد', true),
      change('Item A', 'عدد', true),
      change('Item B', 'متر', false),
      change('Item B', 'متر', true),
    ]);
    expect(list.slice(43)).toEqual([
      { key: 'item a', name: 'Item A', unit: 'عدد' },
      { key: 'item b', name: 'Item B', unit: 'متر' },
    ]);
  });

  it('drops a default taken out and brings it back in its place with the new name and unit', () => {
    const first = baseAt(3);
    const out = buildBaseList([change(first.name, first.unit, false)]);
    expect(out).toHaveLength(42);
    expect(out.some((entry) => entry.key === materialNameKey(first.name))).toBe(false);
    const back = buildBaseList([
      change(first.name, first.unit, false),
      change(first.name.toUpperCase(), 'وحدة', true),
    ]);
    expect(back).toHaveLength(43);
    expect(back[3]).toEqual({
      key: materialNameKey(first.name),
      name: first.name.toUpperCase(),
      unit: 'وحدة',
    });
  });

  it('knows whether a key is in the list', () => {
    const odf = materialNameKey('ODF 144');
    expect(isInBaseList(odf, [])).toBe(true);
    expect(isInBaseList(odf, [change('ODF 144', 'عدد', false)])).toBe(false);
    expect(isInBaseList('nothing', [])).toBe(false);
    expect(isInBaseList('nothing', [change('Nothing', 'عدد', true)])).toBe(true);
  });
});

describe('rows and warnings', () => {
  const choice = MaterialChoiceSchema.parse({ kind: 'other', specs: {}, main: 'مجموعة' });
  const choices: ChoiceMap = new Map([['mystery', { version: 2, choice }]]);
  const entries = [
    { key: 'odf 144', name: 'ODF 144', unit: 'عدد' },
    { key: 'mystery', name: 'Mystery', unit: 'عدد' },
    { key: 'unknown thing', name: 'Unknown thing', unit: 'عدد' },
  ];

  it('warns only `unread` in the base list', () => {
    const rows = buildRows(entries, choices, null);
    expect(rows.map((row) => row.warning)).toEqual([null, null, 'unread']);
    expect(rows[1]).toMatchObject({
      choiceVersion: 2,
      state: { source: 'manual', main: 'مجموعة' },
    });
  });

  it('warns `no_works_group` when the main group is not in the contract BOQ', () => {
    const rows = buildRows(entries, choices, new Set(['ODF']));
    expect(rows.map((row) => row.warning)).toEqual([null, 'no_works_group', 'unread']);
    expect(buildRows(entries, choices, new Set())[0]?.warning).toBe('no_works_group');
  });

  it('lists the kinds mains with the BOQ mains, sorted', () => {
    const mains = knownMains(['زائد', 'ODF']);
    expect(mains).toContain('زائد');
    expect(mains).toContain('بنادل');
    expect(mains.filter((main) => main === 'ODF')).toHaveLength(1);
    expect([...mains].sort()).toEqual(mains);
  });
});
