import type { AuthApi } from '../../auth/api/api-client';
import { createContractorsApi } from './contractors-api';
import { P1, U1 } from '../model/test-fixtures';
import { K1, L1, R1 } from '../model/contractor-fixtures';

describe('createContractorsApi (ADR-074 part 3-B)', () => {
  it('uses the web routes, methods and bodies', async () => {
    const fn = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createContractorsApi({ call: fn as unknown as AuthApi['call'] });
    const input = {
      name: 'N',
      contactName: 'C',
      contactPhone: '0100',
      commercialRegister: null,
      taxCard: null,
    };
    await api.listContractors();
    await api.createContractor(input);
    await api.updateContractor(K1, input, 4);
    await api.projectContractors(P1, true);
    await api.projectContractors(P1, false);
    await api.removeRegistration(P1, R1);
    await api.updateLineQuantity(P1, R1, L1, '5');
    await api.removeLine(P1, R1, L1);
    await api.addPrice(P1, R1, L1, { effectiveFrom: '2026-12-01', unitPrice: '9' });
    await api.listAccounts(P1, R1);
    await api.createAccount(P1, R1, {
      email: 'a@b.co',
      displayName: 'A',
      password: 'x'.repeat(12),
      locale: 'ar',
    });
    await api.setAccountActive(P1, R1, U1, false);
    const base = `/admin/projects/${P1}/contractors`;
    expect(
      fn.mock.calls.map((args) => [args[0], (args[2] as { method?: string } | undefined)?.method]),
    ).toEqual([
      ['/admin/contractors', undefined],
      ['/admin/contractors', 'POST'],
      [`/admin/contractors/${K1}`, 'PATCH'],
      [base, undefined],
      [`/projects/${P1}/contractors`, undefined],
      [`${base}/${R1}`, 'DELETE'],
      [`${base}/${R1}/lines/${L1}`, 'PATCH'],
      [`${base}/${R1}/lines/${L1}`, 'DELETE'],
      [`${base}/${R1}/lines/${L1}/prices`, 'POST'],
      [`${base}/${R1}/accounts`, undefined],
      [`${base}/${R1}/accounts`, 'POST'],
      [`${base}/${R1}/accounts/${U1}`, 'PATCH'],
    ]);
    expect(fn.mock.calls[2]?.[2]).toEqual({
      method: 'PATCH',
      body: { ...input, expectedVersion: 4 },
    });
    expect(fn.mock.calls[6]?.[2]).toEqual({ method: 'PATCH', body: { quantity: '5' } });
    expect(fn.mock.calls[11]?.[2]).toEqual({ method: 'PATCH', body: { isActive: false } });
  });
});
