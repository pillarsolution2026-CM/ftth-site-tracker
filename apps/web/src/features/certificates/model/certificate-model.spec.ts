import { describe, expect, it } from 'vitest';
import { CERTIFICATE_CONFLICT_REASONS } from '@ftth/shared';
import { LOCALES, translate } from '@ftth/i18n';
import { ApiClientError } from '@/shared/api/bff-client';
import {
  CERT_FEATURE,
  CERT_ITEM,
  CERT_SITE,
  certificate,
  certificateLine,
  certificateOptions,
} from '@/test-utils/certificates';
import {
  buildApproval,
  buildScope,
  optionsWithStored,
  partAvailable,
  scopeToDraft,
  cabinetKey,
  certificateErrorKey,
  EMPTY_SCOPE_DRAFT,
  isVersionChanged,
  lineMoneyText,
  REASON_MESSAGES,
  todayInCairo,
  totalMoneyText,
} from './certificate-model';

describe('conflict reasons', () => {
  it('has a message for every reason in every language', () => {
    for (const reason of CERTIFICATE_CONFLICT_REASONS) {
      const key = REASON_MESSAGES[reason];
      expect(key).toBe(`certificates.reasons.${reason}`);
      for (const locale of LOCALES) {
        expect(translate(locale, key)).not.toBe(key);
      }
      const error = new ApiClientError('CONFLICT', 409, { reason });
      expect(certificateErrorKey(error)).toBe(key);
    }
  });

  it('falls back to the error code and knows the version conflict', () => {
    expect(certificateErrorKey(new ApiClientError('FORBIDDEN', 403))).toBe('errors.FORBIDDEN');
    expect(certificateErrorKey(new ApiClientError('CONFLICT', 409, { reason: 'NEW_ONE' }))).toBe(
      'errors.CONFLICT',
    );
    expect(
      isVersionChanged(new ApiClientError('CONFLICT', 409, { reason: 'VERSION_CHANGED' })),
    ).toBe(true);
  });
});

describe('display rounding', () => {
  it('rounds lines to 2 and totals to 3 decimals, as strings', () => {
    expect(totalMoneyText('420685.92232776')).toBe('420685.922');
    expect(lineMoneyText('129.6288')).toBe('129.63');
    expect(lineMoneyText('0.005')).toBe('0.01');
  });

  it('gives the Cairo calendar day', () => {
    expect(todayInCairo(new Date('2026-11-29T22:30:00Z'))).toBe('2026-11-30');
    expect(todayInCairo(new Date('2026-11-29T10:00:00Z'))).toBe('2026-11-29');
  });
});

describe('buildScope', () => {
  const options = certificateOptions();
  const draft = {
    ...EMPTY_SCOPE_DRAFT,
    siteIds: [CERT_SITE],
    cabinets: { [cabinetKey(CERT_SITE, '1-4')]: 'civil' as const },
    elements: { [CERT_FEATURE]: 'both' as const },
    cuts: { [CERT_ITEM]: '3.5' },
  };

  it('builds sites, cabinets with parts, elements and cuts', () => {
    const result = buildScope(options, draft);
    expect(result).toEqual({
      ok: true,
      scope: {
        siteIds: [CERT_SITE],
        cabinets: [{ siteId: CERT_SITE, cabinetName: '1-4', part: 'civil' }],
        mainElements: [{ featureId: CERT_FEATURE, part: 'both' }],
        addClientCuts: [{ workOrderItemId: CERT_ITEM, quantity: '3.5' }],
      },
    });
  });

  it('leaves out picks of an unticked site', () => {
    const result = buildScope(options, {
      ...draft,
      siteIds: ['d1000000-0000-4000-8000-000000000002'],
      cuts: {},
    });
    expect(result.ok).toBe(false);
  });

  it('compares a cut with the open quantity exactly', () => {
    const above = buildScope(options, { ...draft, cuts: { [CERT_ITEM]: '3.5001' } });
    expect(above.ok === false && above.errors.cuts[CERT_ITEM]).toBe(
      'certificates.picker.cutAboveOpen',
    );
    const zero = buildScope(options, { ...draft, cuts: { [CERT_ITEM]: '0' } });
    expect(zero.ok === false && zero.errors.cuts[CERT_ITEM]).toBe('certificates.picker.cutInvalid');
  });

  it('reads a typed cut like «.35» or Arabic digits and sends the clean string', () => {
    const dot = buildScope(options, { ...draft, cuts: { [CERT_ITEM]: '.35' } });
    expect(dot.ok && dot.scope.addClientCuts).toEqual([
      { workOrderItemId: CERT_ITEM, quantity: '0.35' },
    ]);
    const arabic = buildScope(options, { ...draft, cuts: { [CERT_ITEM]: '٣٫٥' } });
    expect(arabic.ok && arabic.scope.addClientCuts).toEqual([
      { workOrderItemId: CERT_ITEM, quantity: '3.5' },
    ]);
    const lone = buildScope(options, { ...draft, cuts: { [CERT_ITEM]: '.' } });
    expect(lone.ok === false && lone.errors.cuts[CERT_ITEM]).toBe('certificates.picker.cutInvalid');
  });

  it('needs a site and something picked', () => {
    const none = buildScope(options, EMPTY_SCOPE_DRAFT);
    expect(none.ok === false && none.errors.sites).toBe(true);
    const empty = buildScope(options, { ...EMPTY_SCOPE_DRAFT, siteIds: [CERT_SITE] });
    expect(empty.ok === false && empty.errors.empty).toBe(true);
  });
});

describe('a stored scope (edit or revision) never loses picks silently', () => {
  const GONE = 'f9000000-0000-4000-8000-00000000dead';
  const scope = {
    siteIds: [CERT_SITE],
    cabinets: [
      { siteId: CERT_SITE, cabinetName: '1-4', part: 'civil' as const },
      { siteId: CERT_SITE, cabinetName: '9-9', part: 'both' as const },
    ],
    mainElements: [{ featureId: GONE, part: 'installation' as const }],
    addClientCuts: [{ workOrderItemId: CERT_ITEM, quantity: '3.5' }],
  };
  const stored = certificate({
    status: 'issued',
    scope,
    lines: [certificateLine({ workOrderItemId: CERT_ITEM, code: '1-1' })],
  });
  const noCuts = { ...certificateOptions(), clientCuts: [] };

  it('keeps a cabinet and an element the newer drawing no longer has, and a used client cut', () => {
    const options = optionsWithStored(noCuts, stored);
    expect(buildScope(options, scopeToDraft(scope), scope)).toEqual({ ok: true, scope });
  });

  it('lists the missing cabinet so it can be removed, and its part can be picked again', () => {
    const options = optionsWithStored(noCuts, stored);
    const listed = options.cabinets.find((c) => c.cabinetName === '9-9');
    expect(listed && partAvailable(listed, 'both')).toBe(true);
    const draft = scopeToDraft(scope);
    draft.cabinets[cabinetKey(CERT_SITE, '9-9')] = '';
    const result = buildScope(options, draft, scope);
    expect(result.ok && result.scope.cabinets.map((c) => c.cabinetName)).toEqual(['1-4']);
  });

  it('adds back to the open cut what the issued certificate itself holds, exactly', () => {
    const options = optionsWithStored(noCuts, stored);
    expect(options.clientCuts[0]).toMatchObject({ workOrderItemId: CERT_ITEM, open: '3.5' });
    const partly = {
      ...noCuts,
      clientCuts: [
        { workOrderItemId: CERT_ITEM, code: '1-1', description: 'x', unit: 'm', open: '0.1' },
      ],
    };
    expect(optionsWithStored(partly, stored).clientCuts[0]?.open).toBe('3.6');
  });

  it('does not add a draft’s own cut: it is still open', () => {
    const draft = certificate({ ...stored, status: 'draft' });
    expect(optionsWithStored(certificateOptions(), draft).clientCuts).toEqual(
      certificateOptions().clientCuts,
    );
  });

  it('a removed cut and an unticked site are still left out', () => {
    const options = optionsWithStored(noCuts, stored);
    const draft = scopeToDraft(scope);
    draft.cuts[CERT_ITEM] = '';
    const result = buildScope(options, draft, scope);
    expect(result.ok && result.scope.addClientCuts).toEqual([]);
  });
});

describe('buildApproval', () => {
  const cert = certificate({
    status: 'issued',
    lines: [certificateLine({ quantity: '12.3456' })],
  });

  it('defaults every line to its own quantity', () => {
    const result = buildApproval(cert, { approvedOn: '2026-11-29', note: ' ', quantities: {} });
    expect(result).toEqual({
      ok: true,
      request: {
        approvedOn: '2026-11-29',
        note: null,
        lines: [{ workOrderItemId: CERT_ITEM, clientQuantity: '12.3456' }],
      },
    });
  });

  it('reads a typed client quantity like «.5» and sends «0.5»', () => {
    const result = buildApproval(cert, {
      approvedOn: '2026-11-29',
      note: '',
      quantities: { [CERT_ITEM]: '.5' },
    });
    expect(result.ok && result.request.lines).toEqual([
      { workOrderItemId: CERT_ITEM, clientQuantity: '0.5' },
    ]);
    const arabic = buildApproval(cert, {
      approvedOn: '2026-11-29',
      note: '',
      quantities: { [CERT_ITEM]: '٢٫٥' },
    });
    expect(arabic.ok && arabic.request.lines[0]?.clientQuantity).toBe('2.5');
  });

  it('refuses a quantity above the line, compared exactly', () => {
    const above = buildApproval(cert, {
      approvedOn: '2026-11-29',
      note: '',
      quantities: { [CERT_ITEM]: '12.3457' },
    });
    expect(above.ok === false && above.lineErrors[CERT_ITEM]).toBe(
      'certificates.approval.aboveLine',
    );
    const equal = buildApproval(cert, {
      approvedOn: '2026-11-29',
      note: '',
      quantities: { [CERT_ITEM]: '12.34560' },
    });
    expect(equal.ok).toBe(false); // five decimals is not a valid quantity
    const less = buildApproval(cert, {
      approvedOn: '2026-11-29',
      note: '',
      quantities: { [CERT_ITEM]: '12.3455' },
    });
    expect(less.ok).toBe(true);
  });
});
