import { ApiError } from '../../auth/api/api-client';
import {
  EMPTY_SCOPE_DRAFT,
  buildApproval,
  buildScope,
  cabinetKey,
  elementName,
  financeProblemOf,
  issueBlocked,
  mayUseFinance,
  partAvailable,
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
  });
});

describe('display helpers', () => {
  it('colours the status and names an element by code, else by type', () => {
    expect(statusTone('draft')).toBe('neutral');
    expect(statusTone('issued')).toBe('brand');
    expect(statusTone('client_approved')).toBe('success');
    const t = (key: string) => `t:${key}`;
    expect(elementName({ featureCode: 'R-7', featureType: 'route' }, t)).toBe('R-7');
    expect(elementName({ featureCode: null, featureType: 'route' }, t)).toBe('t:featureType.route');
    expect(elementName({ featureCode: null, featureType: 'alien' }, t)).toBe('—');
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
    expect(issueBlocked(certificate({ checks: { planningMissing: [], outsideZone } }))).toBe(true);
  });
});

describe('buildScope', () => {
  it('needs a site, then something picked', () => {
    expect(buildScope(OPTIONS, EMPTY_SCOPE_DRAFT)).toEqual({ ok: false, error: 'noSites' });
    expect(buildScope(OPTIONS, { ...EMPTY_SCOPE_DRAFT, siteIds: [S1] })).toEqual({
      ok: false,
      error: 'nothingPicked',
    });
  });

  it('takes the picks of the ticked sites only', () => {
    const result = buildScope(OPTIONS, {
      siteIds: [S1],
      cabinets: { [cabinetKey(S1, '1-4')]: 'civil', [cabinetKey(S2, '2-1')]: 'both' },
      elements: { [F1]: 'installation' },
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

  it('offers «both» only when both parts are open', () => {
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'both')).toBe(false);
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'civil')).toBe(true);
    expect(partAvailable({ civilOpen: true, installationOpen: false }, 'installation')).toBe(false);
  });
});

describe('buildApproval', () => {
  const issued = certificate({ status: 'issued', number: 4, issueDate: '2026-12-01' });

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
