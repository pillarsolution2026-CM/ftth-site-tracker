import type { AdminUser, Assignment, SupervisorSitesResponse } from '@ftth/shared';
import type { PeopleApi } from '../api/people-api';

/** technical: shared test data of the users / team screens (ADR-074 part 3-A). */
export const P1 = '11111111-1111-4111-8111-111111111111';
export const U1 = '22222222-2222-4222-8222-222222222222';
export const U2 = '33333333-3333-4333-8333-333333333333';
export const U3 = '44444444-4444-4444-8444-444444444444';
export const A1 = '55555555-5555-4555-8555-555555555555';
export const S1 = '66666666-6666-4666-8666-666666666666';
export const S2 = '77777777-7777-4777-8777-777777777777';
export const W1 = '88888888-8888-4888-8888-888888888888';

export function user(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: U1,
    email: 'ali@example.com',
    displayName: 'Ali',
    locale: 'ar',
    isAdmin: false,
    isActive: true,
    createdAt: '2026-12-01T10:00:00+02:00',
    ...overrides,
  };
}

export function assignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: A1,
    userId: U1,
    userEmail: 'ali@example.com',
    userDisplayName: 'Ali',
    userIsActive: true,
    role: 'supervisor',
    zoneId: null,
    zoneName: null,
    createdAt: '2026-12-01T10:00:00+02:00',
    ...overrides,
  };
}

export const SITES: SupervisorSitesResponse = {
  sites: [
    { siteId: S1, name: 'Site A', workOrderId: W1, workOrderNumber: 'WO-1' },
    { siteId: S2, name: 'Site B', workOrderId: W1, workOrderNumber: 'WO-1' },
  ],
  supervisors: [
    { userId: U1, displayName: 'Ali', email: 'ali@example.com', isActive: true, siteIds: [S1] },
  ],
};

/** Every method rejects unless overridden. */
export function fakePeopleApi(overrides: Partial<PeopleApi> = {}): PeopleApi {
  const reject = () => jest.fn(async () => Promise.reject(new Error('not stubbed')));
  return {
    listUsers: reject(),
    createUser: reject(),
    setUserActive: reject(),
    listAssignments: reject(),
    assign: reject(),
    unassign: reject(),
    supervisorSites: reject(),
    replaceSupervisorSites: reject(),
    ...overrides,
  };
}
