import type { AuthApi } from '../../auth/api/api-client';
import { createContractsApi } from './contracts-api';
import { K1, T1 } from '../model/contract-fixtures';

describe('createContractsApi (ADR-074 part 4)', () => {
  it('uses the web routes, methods and bodies', async () => {
    const fn = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createContractsApi({ call: fn as unknown as AuthApi['call'] });
    const item = { kind: 'heading' as const, code: '1', description: null };
    await api.listContracts();
    await api.getContract(K1);
    await api.createContract({ number: 'C', name: 'N', client: 'T', currency: 'EGP' });
    await api.updateContract(K1, { vatPercent: '14' }, 3);
    await api.addItem(K1, item, false, 3);
    await api.updateItem(K1, T1, item, true, 3);
    await api.removeItem(K1, T1, 3);
    await api.setItemGroup(K1, T1, { main: 'A', sub: null }, 3);
    await api.setItemGroup(K1, T1, { main: null, sub: null }, 3);
    await api.approve(K1, 3);
    const base = `/admin/contracts/${K1}`;
    expect(
      fn.mock.calls.map((args) => [args[0], (args[2] as { method?: string } | undefined)?.method]),
    ).toEqual([
      ['/admin/contracts', undefined],
      [base, undefined],
      ['/admin/contracts', 'POST'],
      [base, 'PATCH'],
      [`${base}/items`, 'POST'],
      [`${base}/items/${T1}`, 'PATCH'],
      [`${base}/items/${T1}?expectedVersion=3`, 'DELETE'],
      [`${base}/items/${T1}/group`, 'PUT'],
      [`${base}/items/${T1}/group`, 'PUT'],
      [`${base}/approve`, 'POST'],
    ]);
    expect(fn.mock.calls[3]?.[2]).toEqual({
      method: 'PATCH',
      body: { vatPercent: '14', expectedVersion: 3 },
    });
    expect(fn.mock.calls[4]?.[2]).toEqual({
      method: 'POST',
      body: { item, acceptDuplicateCode: false, expectedVersion: 3 },
    });
    expect(fn.mock.calls[7]?.[2]).toEqual({
      method: 'PUT',
      body: { main: 'A', sub: null, expectedVersion: 3 },
    });
    expect(fn.mock.calls[8]?.[2]).toEqual({
      method: 'PUT',
      body: { main: null, expectedVersion: 3 },
    });
  });
});
