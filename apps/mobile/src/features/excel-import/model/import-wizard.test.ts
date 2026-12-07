import {
  INITIAL_WIZARD_STATE,
  buildContractCommitPayload,
  buildContractorCommitPayload,
  commitBlockers,
  deriveSelection,
  parseHeaderRow,
  wizardReducer,
  type WizardAction,
  type WizardState,
} from './import-wizard';
import { sumDecimals } from './decimals';
import { previewResponse } from './import-fixtures';

const run = (...actions: WizardAction[]): WizardState =>
  actions.reduce(wizardReducer, INITIAL_WIZARD_STATE);
const loaded = (over = {}) => ({ type: 'previewLoaded' as const, preview: previewResponse(over) });

describe('import wizard on the phone (ADR-074 part 5-D2)', () => {
  it('reads the header row typed on an iPhone: Arabic digits or hidden marks', () => {
    expect(parseHeaderRow('3')).toBe(3);
    expect(parseHeaderRow('٣')).toBe(3);
    expect(parseHeaderRow('١٢')).toBe(12);
    expect(parseHeaderRow('\u200E7')).toBe(7);
    expect(parseHeaderRow('')).toBeNull();
    expect(parseHeaderRow('0')).toBeNull();
    expect(parseHeaderRow('2a')).toBeNull();
  });

  it('adds decimals exactly', () => {
    expect(sumDecimals(['0.1', '0.2', '10'])).toBe('10.3');
    expect(sumDecimals(['1.005', '-0.005', 'x'])).toBe('1');
  });

  it('blocks a contract until errors are left out and repeated codes decided', () => {
    let state = run(loaded());
    expect(commitBlockers(state, { target: 'contract' })).toEqual([
      'errorRows',
      'unresolvedDuplicates',
    ]);
    state = run(
      loaded(),
      { type: 'setExcludeErrorRows', value: true },
      { type: 'decide', code: 'C3', decision: 'keep' },
    );
    expect(commitBlockers(state, { target: 'contract' })).toEqual([]);
    expect(deriveSelection(state).total).toBe('40');
    expect(buildContractCommitPayload(state, 7)).toEqual({
      fileSha256: 'b'.repeat(64),
      sheetName: 'BOQ',
      headerRow: 1,
      mapping: previewResponse().mapping,
      excludedRowNumbers: [5],
      acceptedDuplicateCodes: ['C3'],
      expectedVersion: 7,
    });
  });

  it('asks for a re-read after a setting changes, and a contractor needs no decisions', () => {
    const changed = run(loaded(), { type: 'setMapping', field: 'unit', column: null });
    expect(commitBlockers(changed, { target: 'contractor' })).toContain('draftNotApplied');
    const contractor = run(loaded(), { type: 'toggleRow', rowNumber: 5 });
    expect(commitBlockers(contractor, { target: 'contractor' })).toEqual([]);
    const target = { kind: 'append' as const, registrationId: 'r1' };
    expect(buildContractorCommitPayload(contractor, target)).toMatchObject({
      excludedRowNumbers: [5],
      mapping: { workType: null, amount: null },
      target,
    });
  });
});
