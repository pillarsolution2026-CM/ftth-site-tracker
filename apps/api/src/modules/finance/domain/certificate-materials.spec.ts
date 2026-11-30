import type { CertificateScope } from '@ftth/shared';
import { describe, expect, it } from 'vitest';
import { pickMaterials, scopeText, type CandidateMaterial } from './certificate-materials.js';

const SITE = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const MAIN = '00000000-0000-4000-8000-0000000000f1';

const line = (materialId: string, over: Partial<CandidateMaterial> = {}): CandidateMaterial => ({
  materialId,
  versionNo: 3,
  nameKey: 'key',
  name: 'name',
  unit: 'unit',
  kind: 'bundle',
  quantity: '2.5',
  status: 'approved',
  workType: 'civil',
  siteId: SITE,
  drawingKind: 'secondary',
  featureId: 'f',
  cabinetKey: '1-4',
  ...over,
});

const scope = (over: Partial<CertificateScope> = {}): CertificateScope => ({
  siteIds: [SITE],
  cabinets: [],
  mainElements: [],
  addClientCuts: [],
  ...over,
});
const cabinet = (part: 'civil' | 'installation' | 'both', cabinetName = ' 1 - 4') => ({
  siteId: SITE,
  cabinetName,
  part,
});
const idsOf = (s: CertificateScope, lines: CandidateMaterial[]) =>
  pickMaterials(s, lines).taken.map((taken) => taken.materialId);

describe('pickMaterials (ADR-065 part 7-C)', () => {
  it('takes whole approved lines in their order and counts the ones not accepted', () => {
    const lines = [
      line('b'),
      line('p', { status: 'pending' }),
      line('a'),
      line('r', { status: 'returned' }),
      line('elsewhere', { status: 'pending', cabinetKey: '1-5' }),
    ];
    const picked = pickMaterials(scope({ cabinets: [cabinet('both')] }), lines);
    expect(picked.notAccepted).toBe(2);
    expect(picked.taken.map((t) => t.materialId)).toEqual(['b', 'a']);
    expect(picked.taken[0]).toEqual({
      materialId: 'b',
      versionNo: 3,
      nameKey: 'key',
      name: 'name',
      unit: 'unit',
      kind: 'bundle',
      quantity: '2.5',
    });
  });

  it('follows the part by the update’s work type', () => {
    const lines = [line('c'), line('i', { workType: 'installation' })];
    expect(idsOf(scope({ cabinets: [cabinet('civil')] }), lines)).toEqual(['c']);
    expect(idsOf(scope({ cabinets: [cabinet('installation')] }), lines)).toEqual(['i']);
    expect(idsOf(scope({ cabinets: [cabinet('both')] }), lines)).toEqual(['c', 'i']);
  });

  it('leaves out other sites, other cabinets, elements of no cabinet and planning', () => {
    const lines = [
      line('site', { siteId: OTHER }),
      line('cabinet', { cabinetKey: '1-5' }),
      line('none', { cabinetKey: null }),
      line('planning', { workType: 'planning' }),
    ];
    expect(pickMaterials(scope({ cabinets: [cabinet('both')] }), lines)).toEqual({
      taken: [],
      notAccepted: 0,
    });
  });

  it('takes a Main element of a General drawing only', () => {
    const lines = [
      line('general', { drawingKind: 'general', featureId: MAIN, cabinetKey: null }),
      line('secondary', { featureId: MAIN, cabinetKey: null }),
      line('other', { drawingKind: 'general', featureId: OTHER, cabinetKey: null }),
    ];
    expect(idsOf(scope({ mainElements: [{ featureId: MAIN, part: 'civil' }] }), lines)).toEqual([
      'general',
    ]);
  });
});

describe('scopeText', () => {
  const cabinets = [cabinet('both', '1-4 '), cabinet('civil', '1-5')];
  const mainElements = [{ featureId: MAIN, part: 'both' as const }];
  it('names what is billed, then the cabinets', () => {
    expect(scopeText(scope({ cabinets }))).toBe('أعمال ثانوي : 1-4، 1-5');
    expect(scopeText(scope({ mainElements }))).toBe('أعمال رئيسي');
    expect(scopeText(scope({ cabinets, mainElements }))).toBe('أعمال ثانوي ورئيسي : 1-4، 1-5');
    expect(scopeText(scope())).toBe('—');
  });
});
