import { describe, expect, it } from 'vitest';
import { BLOWING_MAIN_GROUP, LINE_MATERIAL_PROBLEMS } from '@ftth/shared';
import { translate, type MessageKey } from '@ftth/i18n';
import { ApiClientError } from '@/shared/api/bff-client';
import {
  MATERIAL_A,
  MATERIAL_B,
  NO_DETAILS,
  materialLine,
  must,
  offeredMaterial,
} from '../testing/fixtures';
import {
  buildMaterials,
  checkDraft,
  draftOfMaterial,
  draftOfOffered,
  drumDifferenceOf,
  failureOfProblem,
  lineProblemOf,
  lineQuantityOf,
  materialFailureOf,
  prefillQuantity,
  renderMessage,
  visibleProblems,
  type MaterialDraft,
} from './installed-materials-model';

const en = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('en', key, params);

const draft = (patch: Partial<MaterialDraft> = {}): MaterialDraft => ({
  ...draftOfMaterial(materialLine()),
  ...patch,
});

const conflict = (reason: string, details: Record<string, unknown> = {}) =>
  new ApiClientError('CONFLICT', 409, { reason, ...details });

describe('drafts of a works line materials (ADR-066)', () => {
  it('turns a recorded material into a draft that keeps its id and details as text', () => {
    const made = draftOfMaterial(
      materialLine({
        id: MATERIAL_B,
        kind: 'bundle',
        quantity: '100',
        details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100', bundleNo: 3 },
      }),
    );
    expect(made).toMatchObject({
      key: MATERIAL_B,
      id: MATERIAL_B,
      quantity: '100',
      drumStart: '0',
      drumEnd: '100',
      bundleNo: '3',
      tubeColour: '',
      address: '',
    });
  });

  it('makes a new draft of an offered material with no id and the quantity given', () => {
    const made = draftOfOffered(offeredMaterial('Pipe 20', 'pipe'), '12');
    expect(made).toMatchObject({ id: null, name: 'Pipe 20', kind: 'pipe', quantity: '12' });
    expect(draftOfOffered(offeredMaterial('Pipe 20', 'pipe'), '').key).not.toBe(made.key);
  });
});

describe('prefill of the first blown cable', () => {
  const abf = offeredMaterial('Blown cable 48', 'abf');
  const line = { main: BLOWING_MAIN_GROUP, quantity: '250.5' };

  it('starts the first ABF of a blowing line with the line quantity', () => {
    expect(prefillQuantity(abf, line, [])).toBe('250.5');
    expect(prefillQuantity(abf, line, [draft({ kind: 'pipe' })])).toBe('250.5');
  });

  it('guesses nothing once there is another cable material', () => {
    expect(prefillQuantity(abf, line, [draft()])).toBe('');
  });

  it('guesses nothing off a blowing line, for another kind, or without a valid quantity', () => {
    expect(prefillQuantity(abf, { main: 'BOX', quantity: '10' }, [])).toBe('');
    expect(prefillQuantity(offeredMaterial('Pipe 20', 'pipe'), line, [])).toBe('');
    expect(prefillQuantity(abf, { main: BLOWING_MAIN_GROUP, quantity: null }, [])).toBe('');
  });

  it('reads the line quantity typed in Arabic digits', () => {
    expect(lineQuantityOf('٢٥٠٫٥')).toBe('250.5');
    expect(lineQuantityOf('0')).toBeNull();
    expect(lineQuantityOf('abc')).toBeNull();
  });
});

describe('checks of one draft (shared rules, live)', () => {
  it('needs a quantity above zero; the empty one shows only after a save was tried', () => {
    expect(checkDraft(draft({ quantity: '' }), false)).toHaveLength(1);
    expect(visibleProblems(draft({ quantity: '' }), false, false)).toEqual([]);
    expect(visibleProblems(draft({ quantity: '' }), false, true)).toHaveLength(1);
    expect(checkDraft(draft({ quantity: '0' }), false)[0]?.field).toBe('quantity');
    expect(checkDraft(draft({ quantity: '100' }), false)).toEqual([]);
  });

  it('takes Arabic digits as Latin ones', () => {
    expect(checkDraft(draft({ quantity: '١٠٠' }), false)).toEqual([]);
  });

  it('compares the drum difference with the quantity, counting up or down', () => {
    expect(drumDifferenceOf(draft({ drumStart: '500', drumEnd: '400' }))).toBe('100');
    expect(checkDraft(draft({ drumStart: '500', drumEnd: '400' }), false)).toEqual([]);
    const wrong = checkDraft(draft({ drumStart: '0', drumEnd: '90' }), false);
    expect(wrong[0]).toMatchObject({ field: 'drumEnd', onSave: false });
    expect(renderMessage(en, must(wrong[0]).message)).toContain('(90)');
  });

  it('wants both drum marks or neither', () => {
    expect(checkDraft(draft({ drumStart: '0' }), false)[0]?.field).toBe('drumEnd');
  });

  it('wants the bundle number of a bundle only on an element of a cabinet', () => {
    const bundle = draft({ kind: 'bundle', quantity: '10', bundleNo: '' });
    expect(checkDraft(bundle, false)).toEqual([]);
    expect(checkDraft(bundle, true)[0]).toMatchObject({ field: 'bundleNo', onSave: true });
    expect(checkDraft({ ...bundle, bundleNo: '٣' }, true)).toEqual([]);
  });

  it('wants the bundle number and the tube colour of a box', () => {
    const box = draft({ kind: 'box', quantity: '1' });
    expect(checkDraft(box, false).map((problem) => problem.field)).toEqual([
      'bundleNo',
      'tubeColour',
    ]);
  });

  it('puts a detail the kind does not take on the line, not on a field', () => {
    const problem = checkDraft(draft({ kind: 'pipe', address: 'Street 4' }), false)[0];
    expect(problem?.field).toBe('line');
  });
});

describe('the check of the whole line (the shared function)', () => {
  const cable = (quantity: string) => draft({ quantity });

  it('is quiet when the blown cable is the blowing quantity exactly', () => {
    const line = { main: BLOWING_MAIN_GROUP, quantity: '100' };
    expect(lineProblemOf(line, [cable('100')], false)).toBeNull();
    expect(
      lineProblemOf(line, [cable('60'), draft({ id: null, key: 'x', quantity: '40' })], false),
    ).toBeNull();
  });

  it('names the blown cable against the blowing quantity of the line', () => {
    const found = lineProblemOf(
      { main: BLOWING_MAIN_GROUP, quantity: '100' },
      [cable('99')],
      false,
    );
    expect(found).toMatchObject({ problem: 'CABLE_MISMATCH', index: null });
    expect(renderMessage(en, must(found).message)).toBe(
      'Blown cable in the materials (99) is not the blowing quantity of the line (100). Correct the quantity.',
    );
  });

  it('checks nothing off a blowing line, and waits while a number is not valid', () => {
    expect(lineProblemOf({ main: 'BOX', quantity: '5' }, [cable('99')], false)).toBeNull();
    const line = { main: BLOWING_MAIN_GROUP, quantity: '100' };
    expect(lineProblemOf(line, [cable('')], false)).toBeNull();
    expect(lineProblemOf({ ...line, quantity: null }, [cable('99')], false)).toBeNull();
  });
});

describe('the materials sent with a correction', () => {
  it('keeps the ids, takes Arabic digits and sends the details as the shared schema wants', () => {
    const built = buildMaterials(
      [
        draft({ quantity: '١٠٠', drumStart: '٠', drumEnd: '١٠٠' }),
        draft({ id: null, key: 'new-1', name: 'Pipe 20', kind: 'pipe', quantity: '5' }),
      ],
      false,
    );
    expect(built).toEqual({
      ok: true,
      materials: [
        {
          id: MATERIAL_A,
          name: 'Blown cable 48',
          quantity: '100',
          details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100' },
        },
        { id: null, name: 'Pipe 20', quantity: '5', details: NO_DETAILS },
      ],
    });
  });

  it('is an empty list when every material was removed (the line then has none)', () => {
    expect(buildMaterials([], false)).toEqual({ ok: true, materials: [] });
  });

  it('refuses while a draft has a problem', () => {
    expect(buildMaterials([draft({ quantity: '' })], false)).toEqual({ ok: false });
    expect(buildMaterials([draft({ drumStart: '0', drumEnd: '5' })], false)).toEqual({ ok: false });
  });
});

describe('refusals of the materials of a line', () => {
  it('has a message for every problem of the shared list', () => {
    for (const problem of LINE_MATERIAL_PROBLEMS) {
      const failure = failureOfProblem(problem, {});
      expect(renderMessage(en, failure.message)).not.toMatch(/^installedMaterials\./);
    }
  });

  it('fills the numbers of the details (strings) and places the message by the 0-based index', () => {
    const drum = failureOfProblem('DRUM_MISMATCH', {
      index: '1',
      drumLength: '90',
      quantity: '100',
    });
    expect(drum).toMatchObject({ index: 1, field: 'drumEnd' });
    expect(renderMessage(en, drum.message)).toBe(
      'The drum difference (90) is not the quantity (100). Correct the quantity or the drum numbers.',
    );
    const cable = failureOfProblem('CABLE_MISMATCH', { materials: '99', works: '100' });
    expect(cable.index).toBeNull();
    expect(renderMessage(en, cable.message)).toContain('(99)');
    const patch = failureOfProblem('PATCH_CORDS_BELOW_MIN', { minimum: '12', recorded: '10' });
    expect(renderMessage(en, patch.message)).toContain('recorded 10, needed 12');
    const offered = failureOfProblem('MATERIAL_NOT_OFFERED', { index: '0', name: 'Pipe 20' });
    expect(renderMessage(en, offered.message)).toContain('“Pipe 20”');
  });

  it('names the field of a detail problem, in every language', () => {
    const failure = failureOfProblem('MATERIAL_DETAIL_INVALID', {
      index: '0',
      key: 'bundleNo',
      problem: 'required',
    });
    expect(failure.field).toBe('bundleNo');
    expect(renderMessage(en, failure.message)).toBe(
      'A material detail is not right: Bundle number is required.',
    );
    expect(renderMessage((k, p) => translate('ar', k, p), failure.message)).toContain(
      'رقم الباندل',
    );
  });

  it('knows the line an approval refusal names', () => {
    expect(failureOfProblem('CABLE_MISMATCH', { updateId: 'u-1', lineNo: '2' }).target).toEqual({
      updateId: 'u-1',
      lineNo: 2,
    });
    expect(failureOfProblem('CABLE_MISMATCH', {}).target).toBeNull();
  });

  it('reads them off a 409 with the reason, and only then', () => {
    expect(materialFailureOf(conflict('DRUM_MISMATCH', { index: '0' }))?.problem).toBe(
      'DRUM_MISMATCH',
    );
    expect(materialFailureOf(conflict('DECISION_CHANGED'))).toBeNull();
    expect(materialFailureOf(new ApiClientError('FORBIDDEN', 403))).toBeNull();
    expect(materialFailureOf(new Error('x'))).toBeNull();
  });
});
