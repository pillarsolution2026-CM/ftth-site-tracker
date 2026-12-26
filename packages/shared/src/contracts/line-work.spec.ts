import { describe, expect, it } from 'vitest';
import draft from './__fixtures__/owner-groups-draft.json' with { type: 'json' };
import type { ItemGroup } from './item-groups.js';
import { isLinearMetreUnit, lineWorkOf } from './line-work.js';

const rows = draft as { description: string | null; expected: ItemGroup | null }[];
/** The readings of every line of the owner's list in one group, each once. */
const of = (main: string, sub?: string | null) => {
  const found = rows.filter(
    (row) => row.expected?.main === main && (sub === undefined || row.expected.sub === sub),
  );
  expect(found.length, `${main} / ${sub}`).toBeGreaterThan(0);
  const out = new Map(
    found.map((row) => {
      const { work, method, laid } = lineWorkOf({
        group: row.expected,
        description: row.description,
      });
      return [`${work}|${method ?? ''}|${laid ?? ''}`, true];
    }),
  );
  return [...out.keys()].sort();
};

describe('what a contract line does to the drawing (ADR-097), on the owner’s list', () => {
  it('digging: a size, micro trench or the asphalt cutter', () => {
    expect(of('حفر', 'ميكرو ترنش')).toEqual(['dig|Micro Trench|']);
    expect(of('حفر').every((key) => key.startsWith('dig|') || key === 'other||')).toBe(true);
  });

  it('bundles are laid, or pulled inside existing pipes, with their tubes', () => {
    expect(of('بنادل', '7 انبوبة')).toContain('lay||7 Way');
    expect(of('بنادل', '12 انبوبة')).toContain('lay||12 Way');
    expect(of('بنادل', 'ماسورة مفردة')).toContain('lay||1 Way');
    expect(of('بنادل').every((key) => /^(lay|pull)\|\|\d+ Way$/.test(key))).toBe(true);
  });

  it('every line of the list is read, and only known works come out', () => {
    for (const row of rows) {
      if (row.expected === null) continue;
      expect(lineWorkOf({ group: row.expected, description: row.description }).work).toBeTruthy();
    }
    expect(of('كونيكتور')).toEqual(['connector||']);
    expect(of('طبات')).toEqual(['end_cap||']);
    expect(of('BOX')).toEqual(['box||']);
    expect(of('أعمال الدفع الهوائي')).toEqual(['cable||']);
  });

  it('a line with no group, or a group it does not know, is written beside the element only', () => {
    expect(lineWorkOf({ group: null, description: 'حفر' }).work).toBe('other');
    expect(lineWorkOf({ group: { main: 'اختبارات', sub: null }, description: '' }).work).toBe(
      'other',
    );
  });

  it('reads the size written in a digging line', () => {
    const dig = lineWorkOf({
      group: { main: 'حفر', sub: 'ثانوي ت عاديه' },
      description: 'حفر بعرض وعمق 35 × 70 سم',
    });
    expect(dig).toMatchObject({
      work: 'dig',
      method: null,
      size: { widthM: '0.35', depthM: '0.70' },
    });
  });

  it('knows a unit of length', () => {
    expect(['م.ط', 'م . ط', 'متر طولي', 'م', 'LM'].map(isLinearMetreUnit)).toEqual(
      Array(5).fill(true),
    );
    expect(['م3', 'عدد', 'م2'].map(isLinearMetreUnit)).toEqual([false, false, false]);
  });
});
