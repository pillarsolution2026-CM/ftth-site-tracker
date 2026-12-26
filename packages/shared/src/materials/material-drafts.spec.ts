import { describe, expect, it } from 'vitest';
import { normalizeDecimalInput } from '../common/decimal.js';
import { BLOWING_MAIN_GROUP, BOX_MAIN_GROUP, type OfferedMaterial } from './installed-materials.js';
import type { MaterialKind } from './material-rules.js';
import {
  buildMaterials,
  checkDraft,
  draftOfOffered,
  failureOfProblem,
  hasDraftProblems,
  lineProblemOf,
  lineProblemsOf,
  prefillQuantity,
  visibleProblems,
  type MaterialDraft,
} from './material-drafts.js';

const offered = (name: string, kind: MaterialKind, main: string): OfferedMaterial => ({
  name,
  unit: 'م',
  state: { kind, specs: {}, main, place: null, source: 'rule' },
});
const ABF = offered('كابل ABF 24', 'abf', BLOWING_MAIN_GROUP);
const BOX = offered('بوكس 8', 'box', BOX_MAIN_GROUP);

const draft = (from: OfferedMaterial, patch: Partial<MaterialDraft> = {}): MaterialDraft => ({
  ...draftOfOffered(from, ''),
  ...patch,
});

describe('typed decimals (phone and web)', () => {
  it('turns Arabic digits and marks into a plain decimal', () => {
    expect(normalizeDecimalInput(' ١٥٠٫٥ ')).toBe('150.5');
    expect(normalizeDecimalInput('۱۲,۲۵')).toBe('12.25');
    expect(normalizeDecimalInput('1٬200')).toBe('1200');
  });

  it('reads a quantity typed with a leading dot and sends the clean string', () => {
    expect(checkDraft(draft(ABF, { quantity: '.5' }), false)).toEqual([]);
    const built = buildMaterials([draft(ABF, { quantity: '٫٥' })], false);
    expect(built.ok && built.materials[0]?.quantity).toBe('0.5');
  });
});

describe('material drafts of a works line (ADR-066)', () => {
  it('gives every new draft its own key and no id', () => {
    const a = draftOfOffered(ABF, '');
    const b = draftOfOffered(ABF, '');
    expect(a.id).toBeNull();
    expect(a.key).not.toBe(b.key);
  });

  it('starts the first blown cable of a blowing line with the line quantity only', () => {
    const line = { main: BLOWING_MAIN_GROUP, quantity: '150' };
    expect(prefillQuantity(ABF, line, [])).toBe('150');
    expect(prefillQuantity(ABF, line, [draft(ABF)])).toBe('');
    expect(prefillQuantity(ABF, { main: BOX_MAIN_GROUP, quantity: '150' }, [])).toBe('');
  });

  it('shows an empty required field only after a save was tried, but blocks it always', () => {
    const empty = draft(BOX);
    expect(visibleProblems(empty, false, false)).toEqual([]);
    expect(visibleProblems(empty, false, true).map((p) => p.field)).toEqual([
      'quantity',
      'bundleNo',
      'tubeColour',
    ]);
    expect(hasDraftProblems([empty], false)).toBe(true);
  });

  it('checks the blown cable against the blowing line exactly, with the server function', () => {
    const line = { main: BLOWING_MAIN_GROUP, quantity: '150' };
    expect(lineProblemOf(line, [draft(ABF, { quantity: '150' })], false)).toBeNull();
    const failure = lineProblemOf(line, [draft(ABF, { quantity: '149.5' })], false);
    expect(failure?.problem).toBe('CABLE_MISMATCH');
    expect(failure?.message.params).toEqual({ materials: '149.5', works: '150' });
  });

  it('gives every problem of the line at once, the cable one beside a drum difference (item 39)', () => {
    const line = { main: BLOWING_MAIN_GROUP, quantity: '150' };
    // Drum 4000 → 3860 = 140, not 149.5; the cable 149.5 is not the line's 150 either.
    const drafts = [draft(ABF, { quantity: '149.5', drumStart: '4000', drumEnd: '3860' })];
    expect(lineProblemOf(line, drafts, false)?.problem).toBe('DRUM_MISMATCH');
    expect(lineProblemsOf(line, drafts).map((p) => p.problem)).toEqual(['CABLE_MISMATCH']);
    // A box line without its box: said with the rest, not after them.
    const boxLine = { main: BOX_MAIN_GROUP, quantity: '1', needsBox: true };
    expect(lineProblemsOf(boxLine, []).map((p) => p.problem)).toEqual(['BOX_MATERIAL_REQUIRED']);
    expect(lineProblemsOf(boxLine, [draft(BOX, { quantity: '1' })])).toEqual([]);
    expect(lineProblemsOf({ ...line, quantity: null }, drafts)).toEqual([]);
  });

  it('marks a drum difference that is not the quantity on the drum end', () => {
    const problems = checkDraft(
      draft(ABF, { quantity: '150', drumStart: '4000', drumEnd: '3860' }),
      false,
    );
    expect(problems).toEqual([expect.objectContaining({ field: 'drumEnd', onSave: false })]);
  });

  it('builds what the recording sends: numbers converted, empty details null', () => {
    const built = buildMaterials(
      [draft(BOX, { quantity: '١', bundleNo: '٣', tubeColour: ' أزرق ' })],
      true,
    );
    expect(built).toEqual({
      ok: true,
      materials: [
        {
          id: null,
          name: 'بوكس 8',
          quantity: '1',
          details: {
            drumStart: null,
            drumEnd: null,
            bundleNo: 3,
            tubeColour: 'أزرق',
            address: null,
          },
        },
      ],
    });
    expect(buildMaterials([draft(BOX)], true)).toEqual({ ok: false });
  });

  it('places a server refusal by its 0-based index and fills its numbers', () => {
    const failure = failureOfProblem('DRUM_MISMATCH', {
      index: '1',
      drumLength: '140',
      quantity: '150',
    });
    expect(failure).toMatchObject({
      index: 1,
      field: 'drumEnd',
      message: {
        key: 'installedMaterials.conflict.DRUM_MISMATCH',
        params: { drumLength: '140', quantity: '150' },
      },
    });
    expect(failureOfProblem('CABLE_MISMATCH', 'not an object').index).toBeNull();
  });
});
