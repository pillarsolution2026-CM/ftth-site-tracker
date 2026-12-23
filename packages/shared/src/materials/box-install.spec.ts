import { describe, expect, it } from 'vitest';
import {
  BOX_INSTALL_SCOPE,
  installsBox,
  needsBoxMaterial,
  performerScopeOf,
} from './box-install.js';
import {
  BLOWING_MAIN_GROUP,
  BOX_MAIN_GROUP,
  lineMaterialsProblem,
  MaterialDetailsSchema,
  type RecordedMaterial,
} from './installed-materials.js';
import type { MaterialKind } from './material-rules.js';
import { failureOfProblem, lineProblemOf, type MaterialDraft } from './material-drafts.js';

// ADR-084 (owner 2026-12-23 / 24): «امنع الحفظ», «تركيب البوكس بس», «من اسمه». The part names are
// those of the owner's trial contractor sheets (work order «تجربه أ», line 2-12-4-2).
const box = { featureType: 'box', main: BOX_MAIN_GROUP };

describe('installsBox (ADR-084)', () => {
  it('is a BOX line on a box given whole, or its part «تركيب البوكس»', () => {
    expect(installsBox({ ...box, scope: null })).toBe(true);
    expect(installsBox({ ...box, scope: BOX_INSTALL_SCOPE })).toBe(true);
  });

  it('reads the part by its name: spaces, diacritics and hamza forms do not matter', () => {
    expect(installsBox({ ...box, scope: '  تَركيب   البوكس ' })).toBe(true);
  });

  it('never asks it of the other parts of the line', () => {
    expect(installsBox({ ...box, scope: 'لحام البوكس' })).toBe(false);
    expect(installsBox({ ...box, scope: 'تركيب الخوصة' })).toBe(false);
  });

  it('is only a BOX line on a box element', () => {
    expect(installsBox({ featureType: 'cabinet', main: BOX_MAIN_GROUP, scope: null })).toBe(false);
    expect(installsBox({ featureType: 'box', main: BLOWING_MAIN_GROUP, scope: null })).toBe(false);
    expect(installsBox({ featureType: 'box', main: null, scope: null })).toBe(false);
    expect(installsBox({ featureType: null, main: BOX_MAIN_GROUP, scope: null })).toBe(false);
  });
});

describe('needsBoxMaterial (ADR-084)', () => {
  const offered = (...kinds: (MaterialKind | null)[]) => kinds.map((kind) => ({ state: { kind } }));

  it('needs it when a box material is offered under the line', () => {
    expect(needsBoxMaterial({ ...box, scope: null }, offered('box_riser', 'box'))).toBe(true);
  });

  it('asks nothing a list without a box material could not give', () => {
    expect(needsBoxMaterial({ ...box, scope: null }, offered('box_riser', null))).toBe(false);
    expect(needsBoxMaterial({ ...box, scope: null }, [])).toBe(false);
  });

  it('asks nothing of a part that does not install the box', () => {
    expect(needsBoxMaterial({ ...box, scope: 'لحام البوكس' }, offered('box'))).toBe(false);
  });
});

describe('performerScopeOf', () => {
  const INSTALL = '00000000-0000-4000-8000-000000000001';
  const WHOLE = '00000000-0000-4000-8000-000000000002';
  const contractors = [
    { contractorLineId: INSTALL, scope: 'تركيب البوكس' },
    { contractorLineId: WHOLE, scope: null },
  ];

  it('is the scope of the contractor line, or the own crew part', () => {
    expect(performerScopeOf({ kind: 'contractor', contractorLineId: INSTALL }, contractors)).toBe(
      'تركيب البوكس',
    );
    expect(
      performerScopeOf({ kind: 'contractor', contractorLineId: WHOLE }, contractors),
    ).toBeNull();
    expect(performerScopeOf({ kind: 'self', scope: 'لحام البوكس' }, contractors)).toBe(
      'لحام البوكس',
    );
    expect(performerScopeOf({ kind: 'self' }, contractors)).toBeNull();
    expect(performerScopeOf(null, contractors)).toBeNull();
  });
});

describe('lineMaterialsProblem with a box to install (ADR-084)', () => {
  const details = MaterialDetailsSchema.parse({});
  const boxDetails = MaterialDetailsSchema.parse({ bundleNo: 1, tubeColour: 'blue' });
  const kinds: Record<string, MaterialKind> = { 'box 8': 'box', riser: 'box_riser' };
  const kindOf = (material: RecordedMaterial) => kinds[material.name] ?? null;
  const line = { main: BOX_MAIN_GROUP, quantity: '1', hasCabinet: true, needsBox: true };

  it('refuses the line with no material at all', () => {
    expect(lineMaterialsProblem(line, [], kindOf)).toEqual({
      problem: 'BOX_MATERIAL_REQUIRED',
      details: {},
    });
  });

  it('refuses the line with other materials but no box', () => {
    expect(
      lineMaterialsProblem(line, [{ name: 'riser', quantity: '1', details }], kindOf)?.problem,
    ).toBe('BOX_MATERIAL_REQUIRED');
  });

  it('takes the line with its box', () => {
    expect(
      lineMaterialsProblem(
        line,
        [
          { name: 'riser', quantity: '1', details },
          { name: 'box 8', quantity: '1', details: boxDetails },
        ],
        kindOf,
      ),
    ).toBeNull();
  });

  it('asks nothing when the line does not install a box', () => {
    expect(lineMaterialsProblem({ ...line, needsBox: false }, [], kindOf)).toBeNull();
    expect(
      lineMaterialsProblem({ main: BOX_MAIN_GROUP, quantity: '1', hasCabinet: true }, [], kindOf),
    ).toBeNull();
  });

  it('names a box material problem first (its detail), the missing box after', () => {
    expect(
      lineMaterialsProblem(line, [{ name: 'box 8', quantity: '1', details }], kindOf)?.problem,
    ).toBe('MATERIAL_DETAIL_INVALID');
  });
});

describe('the drafts of a line that installs a box (phone and web)', () => {
  const draft = (kind: MaterialKind | null, extra: Partial<MaterialDraft> = {}): MaterialDraft => ({
    key: 'new-1',
    id: null,
    name: kind === 'box' ? 'بوكس فيبر 8 فرعه بسبليتر 1:4' : 'طالعة بوكس',
    unit: 'عدد',
    kind,
    main: BOX_MAIN_GROUP,
    quantity: '1',
    drumStart: '',
    drumEnd: '',
    bundleNo: kind === 'box' ? '1' : '',
    tubeColour: kind === 'box' ? 'أزرق' : '',
    address: '',
    ...extra,
  });
  const line = { main: BOX_MAIN_GROUP, quantity: '1', needsBox: true };

  it('says the box material is required, on the line as a whole', () => {
    const failure = lineProblemOf(line, [], true);
    expect(failure?.problem).toBe('BOX_MATERIAL_REQUIRED');
    expect(failure?.index).toBeNull();
    expect(failure?.field).toBe('line');
    expect(failure?.message).toEqual({ key: 'installedMaterials.conflict.BOX_MATERIAL_REQUIRED' });
    expect(lineProblemOf(line, [draft('box_riser')], true)?.problem).toBe('BOX_MATERIAL_REQUIRED');
  });

  it('is satisfied by a box material', () => {
    expect(
      lineProblemOf(line, [draft('box_riser'), draft('box', { key: 'new-2' })], true),
    ).toBeNull();
  });

  it('asks nothing of a line that does not install a box', () => {
    expect(lineProblemOf({ ...line, needsBox: false }, [], true)).toBeNull();
  });

  it('reads the server refusal the same way', () => {
    expect(failureOfProblem('BOX_MATERIAL_REQUIRED', { line: '0' })).toMatchObject({
      problem: 'BOX_MATERIAL_REQUIRED',
      index: null,
      field: 'line',
      message: { key: 'installedMaterials.conflict.BOX_MATERIAL_REQUIRED' },
    });
  });
});
