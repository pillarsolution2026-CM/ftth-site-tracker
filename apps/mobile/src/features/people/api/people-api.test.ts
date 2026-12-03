import type { AuthApi } from '../../auth/api/api-client';
import { createPeopleApi } from './people-api';
import { A1, P1, S1, U1 } from '../model/test-fixtures';

describe('createPeopleApi (ADR-074 part 3-A)', () => {
  it('uses the web routes, methods and bodies', async () => {
    const fn = jest.fn<Promise<unknown>, unknown[]>(async () => null);
    const api = createPeopleApi({ call: fn as unknown as AuthApi['call'] });
    await api.listUsers();
    await api.createUser({
      email: 'a@b.co',
      displayName: 'A',
      password: 'x'.repeat(12),
      locale: 'ar',
    });
    await api.setUserActive(U1, false);
    await api.setUserActive(U1, true);
    await api.listAssignments(P1);
    await api.assign(P1, U1, 'qc');
    await api.unassign(P1, A1);
    await api.supervisorSites(P1);
    await api.replaceSupervisorSites(P1, U1, [S1]);
    expect(
      fn.mock.calls.map((args) => [args[0], (args[2] as { method?: string })?.method]),
    ).toEqual([
      ['/admin/users', undefined],
      ['/admin/users', 'POST'],
      [`/admin/users/${U1}/deactivate`, 'POST'],
      [`/admin/users/${U1}/reactivate`, 'POST'],
      [`/admin/projects/${P1}/assignments`, undefined],
      [`/admin/projects/${P1}/assignments`, 'POST'],
      [`/admin/projects/${P1}/assignments/${A1}`, 'DELETE'],
      [`/projects/${P1}/supervisor-sites`, undefined],
      [`/projects/${P1}/supervisors/${U1}/sites`, 'PUT'],
    ]);
    expect(fn.mock.calls[5]?.[2]).toEqual({
      method: 'POST',
      body: { userId: U1, role: 'qc', zoneId: null },
    });
    expect(fn.mock.calls[8]?.[2]).toEqual({ method: 'PUT', body: { siteIds: [S1] } });
  });
});
