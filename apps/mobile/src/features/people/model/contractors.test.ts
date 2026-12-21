import { ApiError } from '../../auth/api/api-client';
import {
  contractorErrorMsg,
  maxAllowedPriceOf,
  registrationTotal,
  translateMsg,
  validateContractorForm,
  validateLineQuantity,
  validatePriceForm,
} from './contractors';
import { line, projectContractors } from './contractor-fixtures';

const availability = projectContractors().availability[0];

describe('contractor rules (ADR-074 part 3-B, same as the web)', () => {
  it('checks a contractor: name, contact, phone; optional fields become null', () => {
    expect(
      validateContractorForm({
        name: ' ',
        contactName: '',
        contactPhone: 'abc',
        commercialRegister: '',
        taxCard: '',
      }),
    ).toEqual({
      ok: false,
      errors: {
        name: 'validation.required',
        contactName: 'validation.required',
        contactPhone: 'contractors.validation.phone',
      },
    });
    expect(
      validateContractorForm({
        name: ' Nile ',
        contactName: 'Hassan',
        contactPhone: '٠١٠٠ 123',
        commercialRegister: ' ',
        taxCard: 'TC-1',
      }),
    ).toEqual({
      ok: true,
      payload: {
        name: 'Nile',
        contactName: 'Hassan',
        contactPhone: '٠١٠٠ 123',
        commercialRegister: null,
        taxCard: 'TC-1',
      },
    });
  });

  it('drops hidden direction marks from a phone typed on an iPhone', () => {
    expect(
      validateContractorForm({
        name: 'Nile',
        contactName: 'Hassan',
        contactPhone: '\u200E01001234567\u200E',
        commercialRegister: '',
        taxCard: '',
      }),
    ).toMatchObject({ ok: true, payload: { contactPhone: '01001234567' } });
  });

  it('caps a quantity at what is free for the scope plus what the line holds', () => {
    expect(validateLineQuantity('90', line(), availability)).toEqual({ ok: true, quantity: '90' });
    expect(validateLineQuantity('.5', line(), availability)).toEqual({ ok: true, quantity: '0.5' });
    expect(validateLineQuantity('٩٠٫٥', line(), availability)).toEqual({
      ok: false,
      error: { key: 'contractors.validation.quantityMax', params: { available: '90' } },
    });
    expect(validateLineQuantity('0', line(), availability)).toEqual({
      ok: false,
      error: { key: 'contractors.validation.quantity' },
    });
  });

  it('a dated price comes after the latest date and stays under the allowed maximum', () => {
    expect(maxAllowedPriceOf(line(), availability)).toBe('100');
    expect(
      validatePriceForm({ effectiveFrom: '2026-11-01', unitPrice: '101' }, line(), availability),
    ).toEqual({
      ok: false,
      errors: {
        effectiveFrom: {
          key: 'contractors.validation.priceDate',
          params: { latest: '2026-11-01' },
        },
        unitPrice: {
          key: 'contractors.validation.priceMaxAllowed',
          params: { maxAllowed: '100' },
        },
      },
    });
    expect(
      validatePriceForm({ effectiveFrom: '2026-12-01', unitPrice: '90' }, line(), availability),
    ).toEqual({ ok: true, payload: { effectiveFrom: '2026-12-01', unitPrice: '90' } });
  });

  it('totals quantity × latest price exactly', () => {
    expect(registrationTotal([line(), line({ quantity: '0.1' })])).toBe('3208');
  });

  it('turns a 409 into words with its figures, the whole line when no scope', () => {
    const error = new ApiError('CONFLICT', 409, 'x', {
      reason: 'QUANTITY_EXCEEDS_WORK_ORDER',
      code: '1.1',
      requestedQuantity: '90',
      availableQuantity: '50',
      workOrderQuantity: '100',
      reservedQuantity: '50',
    });
    const message = contractorErrorMsg(error);
    expect(message.key).toBe('contractors.reasons.QUANTITY_EXCEEDS_WORK_ORDER');
    const t = jest.fn((key: string, params?: Record<string, string | number>) =>
      key === 'contractors.scope.whole' ? 'WHOLE' : `${key} ${JSON.stringify(params)}`,
    );
    expect(translateMsg(t, message)).toContain('"scope":"WHOLE"');
    expect(
      contractorErrorMsg(new ApiError('CONFLICT', 409, 'x', { reason: 'STALE_VERSION' })),
    ).toEqual({
      key: 'contractors.reasons.STALE_VERSION',
    });
    expect(contractorErrorMsg(new ApiError('NETWORK', 0))).toEqual({ key: 'errors.NETWORK' });
  });
});
