import { describe, expect, it } from 'vitest';
import { CONTRACTOR_CERTIFICATE_CONFLICT_REASONS } from '@ftth/shared';
import { messages } from '@ftth/i18n';
import { ApiClientError } from '@/shared/api/bff-client';
import {
  CC_CONTRACTOR,
  CC_FEATURE,
  CC_SITE,
  contractorOptions,
} from '@/test-utils/contractor-certificates';
import {
  buildScope,
  cabinetKey,
  contractorCertificateErrorKey,
  EMPTY_SCOPE_DRAFT,
  isVersionChanged,
  openPartKeys,
  optionsWithStored,
  REASON_MESSAGES,
  scopeToDraft,
} from './contractor-certificate-model';

describe('conflict reasons', () => {
  it('has a message for every reason of the contract, in all three languages', () => {
    for (const reason of CONTRACTOR_CERTIFICATE_CONFLICT_REASONS) {
      const key = REASON_MESSAGES[reason];
      for (const locale of ['ar', 'en', 'fr'] as const) {
        const text = key
          .split('.')
          .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)[part],
            messages[locale],
          );
        expect(typeof text).toBe('string');
      }
    }
  });

  it('maps a 409 reason, the 503 converter and any other error', () => {
    const conflict = new ApiClientError('CONFLICT', 409, { reason: 'OVERLAPS_DRAFT' });
    expect(contractorCertificateErrorKey(conflict)).toBe(REASON_MESSAGES.OVERLAPS_DRAFT);
    const converter = new ApiClientError('INTERNAL', 503, { reason: 'CONVERTER_UNAVAILABLE' });
    expect(contractorCertificateErrorKey(converter)).toBe(REASON_MESSAGES.CONVERTER_UNAVAILABLE);
    expect(contractorCertificateErrorKey(new ApiClientError('FORBIDDEN', 403))).toBe(
      'errors.FORBIDDEN',
    );
    expect(
      isVersionChanged(new ApiClientError('CONFLICT', 409, { reason: 'VERSION_CHANGED' })),
    ).toBe(true);
    expect(isVersionChanged(conflict)).toBe(false);
  });
});

describe('buildScope', () => {
  it('needs a site, then a cabinet or a Main element', () => {
    const options = contractorOptions();
    expect(buildScope(options, EMPTY_SCOPE_DRAFT)).toEqual({ ok: false, errors: { sites: true } });
    expect(buildScope(options, { ...EMPTY_SCOPE_DRAFT, siteIds: [CC_SITE] })).toEqual({
      ok: false,
      errors: { empty: true },
    });
  });

  it('builds the scope from the picks of the ticked sites', () => {
    const result = buildScope(contractorOptions(), {
      siteIds: [CC_SITE],
      cabinets: { [cabinetKey(CC_SITE, '1-4')]: true, [cabinetKey(CC_SITE, '1-5')]: false },
      elements: { [CC_FEATURE]: true },
    });
    expect(result).toEqual({
      ok: true,
      scope: {
        siteIds: [CC_SITE],
        cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
        mainElementFeatureIds: [CC_FEATURE],
      },
    });
  });

  it('leaves out the picks of an unticked site', () => {
    const result = buildScope(contractorOptions(), {
      siteIds: [],
      cabinets: { [cabinetKey(CC_SITE, '1-4')]: true },
      elements: {},
    });
    expect(result.ok).toBe(false);
  });

  it('keeps a pick of the stored scope that the options no longer list (newer drawing)', () => {
    const gone = '0199a000-0000-7000-8000-00000000dead';
    const stored = {
      siteIds: [CC_SITE],
      cabinets: [
        { siteId: CC_SITE, cabinetName: '1-4' },
        { siteId: CC_SITE, cabinetName: '9-9' },
      ],
      mainElementFeatureIds: [gone],
    };
    expect(buildScope(contractorOptions(), scopeToDraft(stored), stored)).toEqual({
      ok: true,
      scope: stored,
    });
    // It is listed, so it can be removed on purpose.
    const offered = optionsWithStored(contractorOptions(), stored);
    const draft = scopeToDraft(stored);
    draft.cabinets[cabinetKey(CC_SITE, '9-9')] = false;
    const removed = buildScope(offered, draft, stored);
    expect(removed.ok && removed.scope.cabinets.map((c) => c.cabinetName)).toEqual(['1-4']);
    // Unticking the site still drops the cabinet.
    const other = buildScope(contractorOptions(), { ...scopeToDraft(stored), siteIds: [] }, stored);
    expect(other.ok).toBe(false);
  });

  it('round-trips a scope through the draft', () => {
    const scope = {
      siteIds: [CC_SITE],
      cabinets: [{ siteId: CC_SITE, cabinetName: '1-4' }],
      mainElementFeatureIds: [CC_FEATURE],
    };
    expect(buildScope(contractorOptions(), scopeToDraft(scope))).toEqual({ ok: true, scope });
  });
});

describe('openPartKeys', () => {
  it('lists the open parts, none when nothing is open', () => {
    expect(openPartKeys({ civilOpen: true, installationOpen: false, planningOpen: true })).toEqual([
      'contractorCertificates.picker.openCivil',
      'contractorCertificates.picker.openPlanning',
    ]);
    expect(
      openPartKeys({ civilOpen: false, installationOpen: false, planningOpen: false }),
    ).toEqual([]);
    expect(CC_CONTRACTOR).toBeTruthy();
  });
});
