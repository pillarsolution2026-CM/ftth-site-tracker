import { ApiError } from '../../auth/api/api-client';
import {
  EMPTY_SCOPE_DRAFT,
  buildApproval,
  buildScope,
  cabinetKey,
  byElementOrder,
  elementName,
  financeListProblemOf,
  financeProblemOf,
  issueBlocked,
  mayUseFinance,
  optionsWithStored,
  partAvailable,
  scopeToDraft,
  statusTone,
  todayInCairo,
} from './finance';
import { F1, I1, I2, OPTIONS, P1, S1, S2, certificate } from './test-fixtures';

const membership = (role: 'admin' | 'pm' | 'qc' | 'supervisor') => ({
  projectId: P1,
  projectName: 'P',
  role,
  zoneIds: [],
  siteIds: [],
});

describe('mayUseFinance (ADR-074 part 2)', () => {
  it('lets a platform admin and the project admin / PM in, never QC or a supervisor', () => {
    expect(mayUseFinance({ isAdmin: true, memberships: [] }, P1)).toBe(true);
    expect(mayUseFinance({ isAdmin: false, memberships: [membership('pm')] }, P1)).toBe(true);
    expect(mayUseFinance({ isAdmin: false, memberships: [membership('admin')] }, P1)).toBe(true);
    expect(mayUseFinance({ isAdmin: false, memberships: [membership('qc')] }, P1)).toBe(false);
    expect(mayUseFinance({ isAdmin: false, memberships: [membership('supervisor')] }, P1)).toBe(
      false,
    );
    expect(mayUseFinance({ isAdmin: false, memberships: [membership('pm')] }, S1)).toBe(false);
  });
});

describe('financeProblemOf', () => {
  it('keeps a known 409 reason, and tells offline apart from the rest', () => {
    expect(
      financeProblemOf(new ApiError('CONFLICT', 409, undefined, { reason: 'VERSION_CHANGED' })),
    ).toEqual({ kind: 'conflict', reason: 'VERSION_CHANGED' });
    expect(
      financeProblemOf(new ApiError('CONFLICT', 409, undefined, { reason: 'SOMETHING_NEW' })),
    ).toEqual({ kind: 'failed' });
    expect(financeProblemOf(new ApiError('NETWORK', 0))).toEqual({ kind: 'offline' });
    expect(financeProblemOf(new Error('x'))).toEqual({ kind: 'failed' });
    expect(financeProblemOf(new ApiError('RATE_LIMITED', 429))).toEqual({ kind: 'rateLimited' });
  });
});

describe('financeListProblemOf', () => {
  it('reads a 404 on a project list as «no work order under a contract yet»', () => {
    expect(financeListProblemOf(new ApiError('NOT_FOUND', 404))).toEqual({ kind: 'noContract' });
  });

  it('keeps every other answer as financeProblemOf reads it', () => {
    expect(financeListProblemOf(new ApiError('NETWORK', 0))).toEqual({ kind: 'offline' });
    expect(financeListProblemOf(new ApiError('FORBIDDEN', 403))).toEqual({ kind: 'failed' });
    expect(financeListProblemOf(new Error('x'))).toEqual({ kind: 'failed' });
  });
});

describe('display helpers', () => {
  it('colours the status', () => {
    expect(statusTone('draft')).toBe('neutral');
    expect(statusTone('issued')).toBe('brand');
    expect(statusTone('client_approved')).toBe('success');
  });

  // ADR-091 (user test item 20): the scope picker listed 4 «وصلة» and 12 «مسار» with no codes.
  it('names an element by its type and code, a route by its ends and length', () => {
    expect(elementName({ featureCode: 'J1', featureType: 'joint' }, 'ar')).toBe(
      'وصلة \u2066J1\u2069',
    );
    expect(elementName({ featureCode: null, featureType: 'joint' }, 'ar')).toBe('وصلة');
    expect(
      elementName(
        {
          featureCode: null,
          featureType: 'route',
          lengthM: '670',
          routeEnds: { fromCode: 'J1', toCode: '1-4' },
        },
        'ar',
      ),
    ).toBe('مسار من \u2066J1\u2069 إلى \u20661-4\u2069 · 670 م');
    expect(elementName({ featureCode: 'X9', featureType: 'alien' }, 'ar')).toBe('\u2066X9\u2069');
    expect(elementName({ featureCode: null, featureType: 'alien' }, 'ar')).toBe('—');
  });

  it('lists elements by type, then codes as numbers', () => {
    const list = [
      { featureCode: 'J10', featureType: 'joint' },
      { featureCode: 'J2', featureType: 'joint' },
    ];
    expect([...list].sort(byElementOrder).map((e) => e.featureCode)).toEqual(['J2', 'J10']);
  });

  it('gives the date of Cairo', () => {
    expect(todayInCairo(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03');
  });
});

describe('issueBlocked', () => {
  it('blocks work outside every zone and a missing VAT %', () => {
    expect(issueBlocked(certificate())).toBe(false);
    const totals = { ...certificate().totals, vatPercent: null, vat: null };
    expect(issueBlocked(certificate({ totals }))).toBe(true);
    const outsideZone = [
      { featureId: F1, featureType: 'box', featureCode: null, siteId: S1, accepted: '1' },
    ];
    const none = { planningMissing: [], outsideZone: [], unfinished: [], numbers: [] };
    expect(issueBlocked(certificate({ checks: { ...none, outsideZone } }))).toBe(true);
  });

  it('blocks a pick that is not finished and numbers to put right (ADR-097)', () => {
    const none = { planningMissing: [], outsideZone: [], unfinished: [], numbers: [] };
    const unfinished = [
      {
        stage: 'civil' as const,
        siteId: S1,
        cabinetName: '1-4',
        featureId: null,
        holding: [],
        holdingCount: 2,
      },
    ];
    expect(issueBlocked(certificate({ checks: { ...none, unfinished } }))).toBe(true);
    const numbers = [{ featureId: F1, problem: 'DUPLICATE' as const }];
    expect(issueBlocked(certificate({ checks: { ...none, numbers } }))).toBe(true);
  });
});

describe('buildScope', () => {
  it('needs a site, then something picked', () => {
    expect(buildScope(OPTIONS, EMPTY_SCOPE_DRAFT)).toEqual({
      ok: false,
      error: 'noSites',
      cuts: {},
    });
    expect(buildScope(OPTIONS, { ...EMPTY_SCOPE_DRAFT, siteIds: [S1] })).toEqual({
      ok: false,
      error: 'nothingPicked',
      cuts: {},
    });
  });

  it('takes the picks of the ticked sites only', () => {
    const result = buildScope(OPTIONS, {
      siteIds: [S1],
      cabinets: { [cabinetKey(S1, '1-4')]: 'civil', [cabinetKey(S2, '2-1')]: 'both' },
      elements: { [F1]: 'installation' },
      cuts: {},
    });
    expect(result).toEqual({
      ok: true,
      scope: {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: F1, part: 'installation' }],
        addClientCuts: [],
      },
    });
  });

  it('reads a cut typed with a leading dot or Arabic marks and sends «0.5»', () => {
    const base = { siteIds: [S1], cabinets: {}, elements: {} };
    for (const typed of ['.5', '٫٥']) {
      const result = buildScope(OPTIONS, { ...base, cuts: { [I2]: typed } });
      expect(result.ok && result.scope.addClientCuts).toEqual([
        { workOrderItemId: I2, quantity: '0.5' },
      ]);
    }
  });

  it('adds a client cut back, refusing more than is open or zero', () => {
    const base = { siteIds: [S1], cabinets: {}, elements: {} };
    expect(buildScope(OPTIONS, { ...base, cuts: { [I2]: '1.5' } })).toEqual({
      ok: true,
      scope: {
        siteIds: [S1],
        cabinets: [],
        mainElements: [],
        addClientCuts: [{ workOrderItemId: I2, quantity: '1.5' }],
      },
    });
    expect(buildScope(OPTIONS, { ...base, cuts: { [I2]: '3' } })).toEqual({
      ok: false,
      error: null,
      cuts: { [I2]: 'cutAboveOpen' },
    });
    expect(buildScope(OPTIONS, { ...base, cuts: { [I2]: '0' } })).toEqual({
      ok: false,
      error: null,
      cuts: { [I2]: 'cutInvalid' },
    });
  });

  it('reads a cut typed on an iPhone: Arabic digits, a comma or hidden marks (owner trial 2026-12-07)', () => {
    const base = { siteIds: [S1], cabinets: {}, elements: {} };
    for (const typed of ['١٫٥', '1,5', '1٫5', '\u200E1.5\u200E']) {
      expect(buildScope(OPTIONS, { ...base, cuts: { [I2]: typed } })).toEqual({
        ok: true,
        scope: {
          siteIds: [S1],
          cabinets: [],
          mainElements: [],
          addClientCuts: [{ workOrderItemId: I2, quantity: '1.5' }],
        },
      });
    }
  });

  it('keeps what an issued certificate holds when it is revised', () => {
    const issued = certificate({
      status: 'issued',
      number: 4,
      scope: {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '9-9', part: 'civil' }],
        mainElements: [{ featureId: F1, part: 'both' }],
        addClientCuts: [{ workOrderItemId: I2, quantity: '1' }],
      },
    });
    const merged = optionsWithStored(OPTIONS, issued);
    expect(merged.cabinets.map((c) => c.cabinetName)).toContain('9-9');
    expect(merged.mainElements[0]).toMatchObject({ civilOpen: true, installationOpen: true });
    // Its own cut is in force, so it counts as open again: 2 listed + 1 of its own.
    expect(merged.clientCuts[0]?.open).toBe('3');
    expect(scopeToDraft(issued.scope)).toEqual({
      siteIds: [S1],
      cabinets: { [cabinetKey(S1, '9-9')]: 'civil' },
      elements: { [F1]: 'both' },
      cuts: { [I2]: '1' },
    });
  });

  it('offers «both» only when both parts are open', () => {
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'both')).toBe(false);
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'civil')).toBe(true);
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'installation')).toBe(false);
  });

  it('locks a stage the server says is not finished, and «both» with it (ADR-097)', () => {
    const open = {
      civilOpen: true,
      installationOpen: true,
      civil: { ready: true, holding: [], holdingCount: 0 },
      installation: { ready: false, holding: [], holdingCount: 3 },
    };
    expect(partAvailable(open, 'civil')).toBe(true);
    expect(partAvailable(open, 'installation')).toBe(false);
    expect(partAvailable(open, 'both')).toBe(false);
  });
});

describe('buildApproval', () => {
  const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });

  it('reads a client quantity typed as «.5» and sends «0.5»', () => {
    const result = buildApproval(issued, {
      approvedOn: '2026-12-03',
      note: '',
      quantities: { [I2]: '.5' },
    });
    expect(result.ok && result.request.lines[1]).toEqual({
      workOrderItemId: I2,
      clientQuantity: '0.5',
    });
  });

  it('sends every line, the untouched ones in full, with the version read', () => {
    const result = buildApproval(issued, {
      approvedOn: '2026-12-03',
      note: '  ',
      quantities: { [I2]: '3.5' },
    });
    expect(result).toEqual({
      ok: true,
      request: {
        approvedOn: '2026-12-03',
        lines: [
          { workOrderItemId: I1, clientQuantity: '10' },
          { workOrderItemId: I2, clientQuantity: '3.5' },
        ],
        note: null,
        expectedVersion: 3,
      },
    });
  });

  it('reads client quantities typed on an iPhone and sends them as plain numbers', () => {
    const result = buildApproval(issued, {
      approvedOn: '2026-12-03',
      note: '',
      quantities: { [I1]: '٩٫٥', [I2]: '\u20663,5\u2069' },
    });
    expect(result).toMatchObject({
      ok: true,
      request: {
        lines: [
          { workOrderItemId: I1, clientQuantity: '9.5' },
          { workOrderItemId: I2, clientQuantity: '3.5' },
        ],
      },
    });
  });

  it('refuses a quantity above the line, a bad number and a bad date', () => {
    const result = buildApproval(issued, {
      approvedOn: '3/12/2026',
      note: '',
      quantities: { [I1]: '10.5', [I2]: 'abc' },
    });
    expect(result).toEqual({
      ok: false,
      lineErrors: { [I1]: 'aboveLine', [I2]: 'invalid' },
      dateError: true,
    });
  });
});
