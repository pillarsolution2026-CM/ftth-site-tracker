import { describe, expect, it } from 'vitest';
import {
  MATERIAL_CONFLICT_REASONS,
  type InstalledMaterial,
  type OfferedMaterial,
  type UpdateMaterialsResponse,
} from '@ftth/shared';
import { ApiClientError } from '@/shared/api/bff-client';
import { translate } from '@ftth/i18n';
import {
  approveAllRequest,
  availableDecisions,
  buildSave,
  cableCheck,
  checkDraft,
  decisionRequest,
  draftOfLine,
  draftOfOffered,
  failureOf,
  patchCordCheck,
  prefillQuantity,
  reasonNeeded,
  rebaseDrafts,
  renderMessage,
  visibleProblems,
  type MaterialDraft,
} from './installed-materials-model';

const ID_1 = '0f8fad5b-d9cb-469f-a165-70867728950a';
const ID_2 = '0f8fad5b-d9cb-469f-a165-70867728950b';
const ID_3 = '0f8fad5b-d9cb-469f-a165-70867728950c';

const NO_DETAILS = {
  drumStart: null,
  drumEnd: null,
  bundleNo: null,
  tubeColour: null,
  address: null,
};

function line(patch: Partial<InstalledMaterial> = {}): InstalledMaterial {
  return {
    id: ID_1,
    name: 'Blown cable 48',
    unit: 'm',
    kind: 'abf',
    specs: {},
    main: 'Blowing',
    quantity: '100',
    details: NO_DETAILS,
    status: 'pending',
    reason: null,
    inCertificate: false,
    versions: [],
    decisions: [],
    ...patch,
  };
}

function offered(kind: OfferedMaterial['state']['kind'], name = 'Item'): OfferedMaterial {
  return {
    name,
    unit: 'm',
    state: { kind, specs: {}, main: 'Group', place: null, source: 'rule' },
  };
}

function draft(patch: Partial<MaterialDraft> = {}): MaterialDraft {
  return { ...draftOfLine(line()), ...patch };
}

function data(patch: Partial<UpdateMaterialsResponse> = {}): UpdateMaterialsResponse {
  return {
    updateId: ID_2,
    version: 3,
    canEdit: true,
    canReview: false,
    hasCabinet: false,
    offered: [],
    lines: [],
    blowingQuantity: '100',
    cableMismatch: null,
    patchCords: null,
    ...patch,
  };
}

const conflict = (reason: string, details: Record<string, unknown> = {}) =>
  new ApiClientError('CONFLICT', 409, { reason, ...details });

describe('review decisions', () => {
  it('offers the decisions not already in force', () => {
    expect(availableDecisions('pending')).toEqual(['approve', 'reject', 'return']);
    expect(availableDecisions('approved')).toEqual(['reject', 'return']);
    expect(availableDecisions('returned')).toEqual(['approve', 'reject']);
    expect(availableDecisions('rejected')).toEqual(['approve', 'return']);
  });

  it('needs a reason to reject, return or change an earlier decision', () => {
    expect(reasonNeeded('approve', 'pending')).toBe(false);
    expect(reasonNeeded('reject', 'pending')).toBe(true);
    expect(reasonNeeded('return', 'pending')).toBe(true);
    expect(reasonNeeded('approve', 'rejected')).toBe(true);
    expect(reasonNeeded('approve', 'returned')).toBe(true);
  });

  it('builds one decision with the version it saw and a trimmed reason', () => {
    expect(decisionRequest(4, line(), 'reject', '  wrong  ')).toEqual({
      expectedVersion: 4,
      decisions: [{ id: ID_1, decision: 'reject', reason: 'wrong' }],
    });
    expect(decisionRequest(4, line(), 'approve', '').decisions[0]?.reason).toBeNull();
  });

  it('approves every pending line of the update, and none when there is none', () => {
    const lines = [
      line({ id: ID_1 }),
      line({ id: ID_2, status: 'approved' }),
      line({ id: ID_3, status: 'pending' }),
      line({ id: ID_3.replace('c', 'd'), status: 'returned' }),
    ];
    expect(approveAllRequest({ version: 7, lines })).toEqual({
      expectedVersion: 7,
      decisions: [
        { id: ID_1, decision: 'approve', reason: null },
        { id: ID_3, decision: 'approve', reason: null },
      ],
    });
    expect(approveAllRequest({ version: 7, lines: lines.slice(1, 2) })).toBeNull();
  });

  it('leaves out a line that is in a certificate', () => {
    const lines = [line({ id: ID_1, inCertificate: true }), line({ id: ID_3 })];
    expect(approveAllRequest({ version: 7, lines })?.decisions.map((d) => d.id)).toEqual([ID_3]);
    expect(approveAllRequest({ version: 7, lines: lines.slice(0, 1) })).toBeNull();
  });
});

describe('drafts and their checks', () => {
  it('starts a draft from a recorded line, details as text', () => {
    const recorded = line({
      details: { ...NO_DETAILS, drumStart: '10', drumEnd: '110', bundleNo: 3 },
    });
    expect(draftOfLine(recorded)).toMatchObject({
      id: ID_1,
      drumStart: '10',
      drumEnd: '110',
      bundleNo: '3',
      tubeColour: '',
    });
  });

  it('needs a quantity above zero, with up to four decimals', () => {
    expect(checkDraft(draft({ quantity: '' }), false)).toMatchObject([
      { field: 'quantity', onSave: true },
    ]);
    expect(checkDraft(draft({ quantity: '0' }), false)[0]?.message.key).toBe(
      'installedMaterials.problem.quantityInvalid',
    );
    expect(checkDraft(draft({ quantity: '1.23456' }), false)).toHaveLength(1);
    expect(checkDraft(draft({ quantity: '١٠٠.٥' }), false)).toEqual([]);
  });

  it('shows the empty-quantity problem only after a save was tried', () => {
    const empty = draft({ quantity: '' });
    expect(visibleProblems(empty, false, false)).toEqual([]);
    expect(visibleProblems(empty, false, true)).toHaveLength(1);
    expect(visibleProblems(draft({ quantity: '0' }), false, false)).toHaveLength(1);
  });

  it('asks for both drum marks or none', () => {
    const problems = checkDraft(draft({ drumStart: '10' }), false);
    expect(problems).toMatchObject([
      { field: 'drumEnd', message: { key: 'installedMaterials.problem.drumBoth' } },
    ]);
  });

  it('compares the drum difference with the quantity, counting up or down', () => {
    expect(checkDraft(draft({ drumStart: '0', drumEnd: '100' }), false)).toEqual([]);
    expect(checkDraft(draft({ drumStart: '250', drumEnd: '150' }), false)).toEqual([]);
    const wrong = checkDraft(draft({ drumStart: '0', drumEnd: '90' }), false);
    expect(wrong).toMatchObject([
      {
        field: 'drumEnd',
        message: {
          key: 'installedMaterials.live.drumMismatch',
          params: { length: '90', quantity: '100' },
        },
      },
    ]);
  });

  it('applies the detail rule of the kind: a box needs bundle number and tube colour', () => {
    const box = draft({ kind: 'box', quantity: '1' });
    expect(checkDraft(box, false).map((p) => p.field)).toEqual(['bundleNo', 'tubeColour']);
    expect(checkDraft({ ...box, bundleNo: '2', tubeColour: 'blue' }, false)).toEqual([]);
    // a bundle needs the number only on an element of a cabinet
    const bundle = draft({ kind: 'bundle', quantity: '5' });
    expect(checkDraft(bundle, false)).toEqual([]);
    expect(checkDraft(bundle, true).map((p) => p.field)).toEqual(['bundleNo']);
  });

  it('puts a detail the kind does not take on the line', () => {
    const problems = checkDraft(draft({ kind: 'pipe', address: 'Street' }), false);
    expect(problems).toMatchObject([
      { field: 'line', message: { key: 'installedMaterials.problem.notAllowed' } },
    ]);
  });

  it('rejects a bundle number out of range and a stale draft', () => {
    expect(
      checkDraft(draft({ kind: 'bundle', bundleNo: '1000' }), false).map((p) => p.message.key),
    ).toContain('installedMaterials.problem.bundleNoInvalid');
    expect(checkDraft(draft({ stale: true }), false)[0]?.message.key).toBe(
      'installedMaterials.problem.stale',
    );
  });
});

describe('prefill and rebase', () => {
  const blown = offered('abf');

  it('prefills a blown cable with the blowing quantity when no other cable line exists', () => {
    expect(prefillQuantity(blown, data(), [])).toBe('100');
    expect(prefillQuantity(offered('pipe'), data(), [])).toBe('');
    expect(prefillQuantity(blown, data({ blowingQuantity: '0' }), [])).toBe('');
  });

  it('does not prefill when a cable line is already typed or decided', () => {
    expect(prefillQuantity(blown, data(), [draft()])).toBe('');
    expect(prefillQuantity(blown, data(), [draft({ removed: true })])).toBe('100');
    const decided = data({ lines: [line({ status: 'approved' })] });
    expect(prefillQuantity(blown, decided, [])).toBe('');
  });

  it('keeps typed values after a reload, marks decided lines and joins returned ones', () => {
    const typed = [
      draft({ id: ID_1, key: ID_1, quantity: '77' }),
      draft({ id: ID_2, key: ID_2, quantity: '5' }),
      draftOfOffered(offered('pipe'), '9'),
    ];
    const latest = [
      line({ id: ID_1 }),
      line({ id: ID_2, status: 'approved' }),
      line({ id: ID_3, status: 'returned' }),
    ];
    const rebased = rebaseDrafts(typed, latest);
    expect(rebased).toHaveLength(4);
    expect(rebased[0]).toMatchObject({ id: ID_1, quantity: '77', stale: false });
    expect(rebased[1]).toMatchObject({ id: ID_2, quantity: '5', stale: true });
    expect(rebased[2]).toMatchObject({ id: null, quantity: '9' });
    expect(rebased[3]).toMatchObject({ id: ID_3 });
  });
});

describe('live update checks', () => {
  it('compares the typed cable and the cable that stays with the blowing quantity', () => {
    const response = data({ blowingQuantity: '100' });
    expect(cableCheck(response, [draft({ quantity: '100' })])).toBeNull();
    expect(cableCheck(response, [draft({ quantity: '60' })])).toEqual({
      materials: '60',
      works: '100',
    });
    const withDecided = data({
      lines: [line({ id: ID_2, status: 'approved', quantity: '40' })],
    });
    expect(cableCheck(withDecided, [draft({ quantity: '60' })])).toBeNull();
    expect(cableCheck(response, [])).toBeNull();
    expect(cableCheck(response, [draft({ kind: 'pipe', quantity: '5' })])).toBeNull();
  });

  it('counts a rejected cable line out', () => {
    const response = data({ lines: [line({ id: ID_2, status: 'rejected', quantity: '40' })] });
    expect(cableCheck(response, [draft({ quantity: '100' })])).toBeNull();
  });

  it('estimates the cabinet patch cords with the typed lines in place of the saved ones', () => {
    const cord = (quantity: string) => draft({ kind: 'patch_cord', quantity });
    const response = data({
      patchCords: { minimum: '10', recorded: '8', missing: '2' },
      lines: [line({ kind: 'patch_cord', quantity: '3' })],
    });
    expect(patchCordCheck(response, [cord('4')])).toEqual({
      minimum: '10',
      recorded: '9',
      missing: '1',
    });
    expect(patchCordCheck(response, [cord('5')])?.missing).toBe('0');
    expect(patchCordCheck(response, [draft()])).toBeNull();
    expect(patchCordCheck(data(), [cord('4')])).toBeNull();
  });
});

describe('save request', () => {
  it('sends every active line with the version and the normalised numbers', () => {
    const built = buildSave(
      3,
      [
        draft({ quantity: '١٠٠', drumStart: '0', drumEnd: '١٠٠' }),
        draft({ id: null, key: 'new-x', kind: 'pipe', name: 'Pipe', quantity: '4' }),
        draft({ id: ID_2, key: ID_2, removed: true }),
      ],
      false,
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request).toEqual({
      expectedVersion: 3,
      lines: [
        {
          id: ID_1,
          name: 'Blown cable 48',
          quantity: '100',
          details: { ...NO_DETAILS, drumStart: '0', drumEnd: '100' },
        },
        { id: null, name: 'Pipe', quantity: '4', details: NO_DETAILS },
      ],
    });
    expect(built.sent).toHaveLength(2);
  });

  it('does not build while a line has a problem', () => {
    expect(buildSave(1, [draft({ quantity: '' })], false)).toEqual({ ok: false });
    expect(buildSave(1, [draft({ drumStart: '0', drumEnd: '5' })], false)).toEqual({ ok: false });
  });

  it('sends an empty list when every line is taken out', () => {
    const built = buildSave(1, [draft({ removed: true })], false);
    expect(built).toMatchObject({ ok: true, request: { lines: [] } });
  });
});

describe('server failures', () => {
  const fill = (reason: string, details: Record<string, unknown> = {}) => {
    const failure = failureOf(conflict(reason, details));
    return { failure, text: renderMessage((k, p) => translate('en', k, p), failure.message) };
  };

  it('has its own message for every conflict reason, in every language', () => {
    for (const reason of MATERIAL_CONFLICT_REASONS) {
      const { failure } = fill(reason, { key: 'drum', problem: 'required' });
      for (const locale of ['ar', 'en', 'fr'] as const) {
        const text = renderMessage((k, p) => translate(locale, k, p), failure.message);
        expect(text, `${reason} ${locale}`).not.toMatch(/installedMaterials\./);
        expect(text.length).toBeGreaterThan(10);
      }
      expect(failure.message.key).toBe(`installedMaterials.conflict.${reason}`);
    }
  });

  it('puts the numbers of the server into the messages', () => {
    expect(fill('PATCH_CORDS_BELOW_MIN', { minimum: '12', recorded: '9' }).text).toContain(
      'recorded 9, needed 12',
    );
    expect(fill('DRUM_MISMATCH', { index: 1, drumLength: '90', quantity: '100' }).text).toContain(
      '(90)',
    );
    expect(fill('CABLE_MISMATCH', { materials: '60', works: '100' }).text).toContain('(60)');
    expect(fill('MATERIAL_NOT_OFFERED', { name: 'Splitter' }).text).toContain('Splitter');
  });

  it('names the line by its 0-based index and the field it belongs to', () => {
    expect(
      fill('DRUM_MISMATCH', { index: 2, drumLength: '1', quantity: '2' }).failure,
    ).toMatchObject({ index: 2, field: 'drumEnd' });
    expect(
      fill('DETAIL_INVALID', { index: 0, key: 'bundleNo', problem: 'required' }).failure,
    ).toMatchObject({ index: 0, field: 'bundleNo' });
    expect(
      fill('DETAIL_INVALID', { index: 0, key: 'address', problem: 'not_allowed' }).failure,
    ).toMatchObject({ index: 0, field: 'line' });
    expect(fill('CABLE_MISMATCH').failure.index).toBeNull();
  });

  it('names the detail in DETAIL_INVALID', () => {
    expect(fill('DETAIL_INVALID', { index: 0, key: 'tubeColour', problem: 'required' }).text).toBe(
      'A material detail is not right: Tube colour is required.',
    );
  });

  it('offers a reload only when the version moved', () => {
    expect(fill('MATERIALS_CHANGED').failure.reload).toBe(true);
    expect(fill('LINE_LOCKED').failure.reload).toBe(false);
  });

  it('falls back to the error code for anything else', () => {
    expect(failureOf(new ApiClientError('FORBIDDEN', 403)).message.key).toBe('errors.FORBIDDEN');
    expect(failureOf(new ApiClientError('CONFLICT', 409, { reason: 'UNKNOWN' })).message.key).toBe(
      'errors.CONFLICT',
    );
    expect(failureOf(new Error('x')).message.key).toBe('errors.INTERNAL');
  });
});
