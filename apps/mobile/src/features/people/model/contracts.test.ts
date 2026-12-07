import { ApiError } from '../../auth/api/api-client';
import {
  EMPTY_CONTRACT_FORM,
  boqDepths,
  contractErrorKey,
  emptyLineForm,
  findDuplicateLines,
  groupSuggestions,
  isUngrouped,
  ungroupedCodesOf,
  validateCreateContract,
  validateGroupForm,
  validateLineForm,
  validateUpdateContract,
} from './contracts';
import { HEADING, T2, contractItem } from './contract-fixtures';

describe('contract rules (ADR-074 part 4, same as the web)', () => {
  it('checks a new contract and upper-cases the currency', () => {
    expect(validateCreateContract(EMPTY_CONTRACT_FORM)).toMatchObject({
      ok: false,
      errors: {
        number: 'validation.required',
        name: 'validation.required',
        client: 'validation.required',
        currency: 'admin.validation.currency',
      },
    });
    expect(
      validateCreateContract({
        ...EMPTY_CONTRACT_FORM,
        number: 'C-1',
        name: 'N',
        client: 'TE',
        currency: 'egp',
        durationDays: '30',
        vatPercent: '١٤',
      }),
    ).toEqual({
      ok: true,
      payload: {
        number: 'C-1',
        name: 'N',
        client: 'TE',
        currency: 'EGP',
        startsOn: null,
        durationDays: 30,
        vatPercent: '14',
        notes: null,
      },
    });
  });

  it('refuses a bad duration, VAT or date on an edit', () => {
    const result = validateUpdateContract({
      ...EMPTY_CONTRACT_FORM,
      number: 'C-1',
      name: 'N',
      client: 'TE',
      durationDays: '3x',
      vatPercent: '120',
      startsOn: '2026-13-40',
    });
    expect(result).toMatchObject({
      ok: false,
      errors: {
        durationDays: 'admin.contracts.validation.duration',
        vatPercent: 'admin.contracts.validation.vatPercent',
        startsOn: 'validation.date',
      },
    });
  });

  it('checks a priced line and a heading', () => {
    expect(validateLineForm(emptyLineForm('item'))).toEqual({
      ok: false,
      errors: {
        code: 'validation.required',
        description: 'validation.required',
        unit: 'validation.required',
        quantity: 'validation.required',
        unitPrice: 'validation.required',
        workType: 'validation.required',
      },
    });
    expect(
      validateLineForm({
        kind: 'item',
        code: ' 1-2 ',
        description: 'Duct',
        unit: 'm',
        quantity: '١٠٫٥',
        unitPrice: '3.1234567',
        workType: 'civil',
      }),
    ).toEqual({ ok: false, errors: { unitPrice: 'validation.priceDecimal' } });
    expect(validateLineForm({ ...emptyLineForm('heading'), code: '2' })).toEqual({
      ok: true,
      data: { kind: 'heading', code: '2', description: null },
    });
  });

  it('finds a repeated code, the depth, the groups', () => {
    const items = [
      HEADING,
      contractItem(),
      contractItem({ id: T2, code: '1-1-1', parentCode: '1-1' }),
    ];
    expect(findDuplicateLines(items, '1-1').map((item) => item.lineNo)).toEqual([2]);
    expect(findDuplicateLines(items, '1-1', contractItem().id)).toEqual([]);
    expect([...boqDepths(items).values()]).toEqual([0, 1, 2]);
    expect(groupSuggestions(items)).toEqual({ mains: ['Civil'], subs: ['Trench'] });
    expect(
      isUngrouped(
        contractItem({ group: { group: null, source: 'none', ruleId: null, ruleGroup: null } }),
      ),
    ).toBe(true);
    expect(validateGroupForm({ main: ' ', sub: '' })).toEqual({
      ok: false,
      errors: { main: 'validation.required' },
    });
    expect(validateGroupForm({ main: 'A', sub: '' })).toEqual({ ok: true, main: 'A', sub: null });
  });

  it('maps the server answers', () => {
    const error = new ApiError('CONFLICT', 409, 'x', {
      reason: 'CONTRACT_ITEMS_UNGROUPED',
      codes: ['1-1', 2],
    });
    expect(contractErrorKey(error)).toBe('admin.contracts.reasons.CONTRACT_ITEMS_UNGROUPED');
    expect(ungroupedCodesOf(error)).toEqual(['1-1']);
    expect(contractErrorKey(new ApiError('NETWORK', 0))).toBe('errors.NETWORK');
  });
});

describe('contract header typed on an iPhone', () => {
  const base = {
    ...EMPTY_CONTRACT_FORM,
    number: 'TR-1',
    name: 'N',
    client: 'C',
    currency: 'egp',
  };

  it('takes a date with a hidden direction mark, Arabic digits or slashes', () => {
    for (const startsOn of ['\u200E2026-12-06', '٢٠٢٦-١٢-٠٦', '2026/12/06', '2026–12–6']) {
      const result = validateCreateContract({ ...base, startsOn });
      expect(result).toMatchObject({ ok: true, payload: { startsOn: '2026-12-06' } });
    }
  });

  it('takes the duration in Arabic digits', () => {
    expect(validateCreateContract({ ...base, durationDays: '٣٦٥' })).toMatchObject({
      ok: true,
      payload: { durationDays: 365 },
    });
  });

  it('still refuses a day-first date', () => {
    expect(validateCreateContract({ ...base, startsOn: '06/12/2026' })).toMatchObject({
      ok: false,
      errors: { startsOn: 'validation.date' },
    });
  });
});
