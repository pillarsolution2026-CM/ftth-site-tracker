import {
  EMPTY_CONTRACTOR_DRAFT,
  buildContractorScope,
  contractorOptionsWithStored,
  contractorScopeToDraft,
  openParts,
  toggled,
} from './contractor';
import { cabinetKey } from './finance';
import { CONTRACTOR_OPTIONS, F1, S1, S2 } from './test-fixtures';

describe('contractor certificate scope (ADR-074 part 2-B)', () => {
  it('needs a site, then a cabinet or an element', () => {
    expect(buildContractorScope(CONTRACTOR_OPTIONS, EMPTY_CONTRACTOR_DRAFT)).toEqual({
      ok: false,
      error: 'noSites',
    });
    expect(
      buildContractorScope(CONTRACTOR_OPTIONS, { ...EMPTY_CONTRACTOR_DRAFT, siteIds: [S1] }),
    ).toEqual({ ok: false, error: 'nothingPicked' });
  });

  it('takes whole cabinets and elements of the ticked sites', () => {
    expect(
      buildContractorScope(CONTRACTOR_OPTIONS, {
        siteIds: [S1],
        cabinets: [cabinetKey(S1, '1-4'), cabinetKey(S2, 'x')],
        elements: [F1],
      }),
    ).toEqual({
      ok: true,
      scope: {
        siteIds: [S1],
        cabinets: [{ siteId: S1, cabinetName: '1-4' }],
        mainElementFeatureIds: [F1],
      },
    });
  });

  it('keeps what a stored certificate holds', () => {
    const scope = {
      siteIds: [S1],
      cabinets: [{ siteId: S1, cabinetName: '7-7' }],
      mainElementFeatureIds: ['cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
    };
    const merged = contractorOptionsWithStored(CONTRACTOR_OPTIONS, scope);
    expect(merged.cabinets.map((c) => c.cabinetName)).toEqual(['1-4', '7-7']);
    const draft = contractorScopeToDraft(scope);
    const result = buildContractorScope(merged, draft, scope);
    expect(result).toEqual({ ok: true, scope });
  });

  it('writes the open parts and toggles a pick', () => {
    const labels = { civil: 'C', installation: 'I', planning: 'P' };
    expect(
      openParts({ civilOpen: true, installationOpen: false, planningOpen: true }, labels),
    ).toBe('C · P');
    expect(
      openParts({ civilOpen: false, installationOpen: false, planningOpen: false }, labels),
    ).toBeNull();
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
  });
});
