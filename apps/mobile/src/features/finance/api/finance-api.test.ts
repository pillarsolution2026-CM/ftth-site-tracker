import type { AuthApi } from '../../auth/api/api-client';
import { createFinanceApi } from './finance-api';
import { C1, P1, S1, W1 } from '../model/test-fixtures';

/** A fake `call` that answers `result` and records its arguments. */
function fakeCall(result: unknown) {
  const fn = jest.fn<Promise<unknown>, unknown[]>(async () => result);
  return { fn, call: fn as unknown as AuthApi['call'] };
}

describe('createFinanceApi (ADR-074 part 2)', () => {
  it('reads the list, one certificate, the options and the work orders', async () => {
    const { fn, call } = fakeCall({});
    const api = createFinanceApi({ call });
    await api.listCertificates(P1);
    await api.getCertificate(P1, C1);
    await api.options(P1);
    await api.listWorkOrders(P1);
    await api.takeoff(P1, W1);
    expect(fn.mock.calls.map((args) => args[0])).toEqual([
      `/projects/${P1}/certificates`,
      `/projects/${P1}/certificates/${C1}`,
      `/projects/${P1}/certificates/options`,
      `/projects/${P1}/work-orders`,
      `/projects/${P1}/work-orders/${W1}/takeoff`,
    ]);
  });

  it('writes with the web routes and bodies', async () => {
    const { fn, call } = fakeCall(null);
    const api = createFinanceApi({ call });
    const scope = { siteIds: [S1], cabinets: [], mainElements: [], addClientCuts: [] };
    await api.create(P1, scope);
    await api.deleteDraft(P1, C1, 3);
    await api.issue(P1, C1, {
      issueDate: '2026-12-03',
      confirmNoPlanning: true,
      expectedVersion: 3,
    });
    const approval = { approvedOn: '2026-12-03', lines: [], note: null, expectedVersion: 4 };
    await api.recordClientApproval(P1, C1, approval);
    expect(fn.mock.calls.map((args) => [args[0], args[2]])).toEqual([
      [`/projects/${P1}/certificates`, { method: 'POST', body: { scope } }],
      [`/projects/${P1}/certificates/${C1}?expectedVersion=3`, { method: 'DELETE' }],
      [
        `/projects/${P1}/certificates/${C1}/issue`,
        {
          method: 'POST',
          body: { issueDate: '2026-12-03', confirmNoPlanning: true, expectedVersion: 3 },
        },
      ],
      [`/projects/${P1}/certificates/${C1}/client-approval`, { method: 'POST', body: approval }],
    ]);
  });
});
