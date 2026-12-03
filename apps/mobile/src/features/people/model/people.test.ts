import { ApiError } from '../../auth/api/api-client';
import {
  assignableUsers,
  groupSitesByWorkOrder,
  matchesSearch,
  mayManageTeam,
  peopleErrorKey,
  sitesErrorKey,
  sortAssignments,
  toggleSite,
  validateUserForm,
} from './people';
import { P1, S1, S2, SITES, U2, U3, assignment, user } from './test-fixtures';

const membership = (role: 'admin' | 'pm' | 'qc' | 'supervisor', projectId = P1) => ({
  projectId,
  projectName: 'P',
  role,
  zoneIds: [],
  siteIds: [],
});

describe('people model (ADR-074 part 3-A)', () => {
  it('opens the team to a platform admin and the project admin / PM only', () => {
    expect(mayManageTeam({ isAdmin: true, memberships: [] }, P1)).toBe(true);
    expect(mayManageTeam({ isAdmin: false, memberships: [membership('pm')] }, P1)).toBe(true);
    expect(mayManageTeam({ isAdmin: false, memberships: [membership('admin')] }, P1)).toBe(true);
    expect(mayManageTeam({ isAdmin: false, memberships: [membership('qc')] }, P1)).toBe(false);
    expect(mayManageTeam({ isAdmin: false, memberships: [membership('supervisor')] }, P1)).toBe(
      false,
    );
    expect(mayManageTeam({ isAdmin: false, memberships: [membership('pm', S1)] }, P1)).toBe(false);
  });

  it('checks a new user like the web', () => {
    const bad = validateUserForm({ email: 'x', displayName: ' ', password: 'short', locale: 'ar' });
    expect(bad).toEqual({
      ok: false,
      errors: {
        email: 'admin.validation.email',
        displayName: 'validation.required',
        password: 'admin.validation.password',
      },
    });
    const good = validateUserForm({
      email: ' Ali@Example.com ',
      displayName: 'Ali',
      password: 'a-long-password',
      locale: 'en',
    });
    expect(good).toEqual({
      ok: true,
      payload: {
        email: 'ali@example.com',
        displayName: 'Ali',
        password: 'a-long-password',
        locale: 'en',
      },
    });
  });

  it('maps the server answers to messages', () => {
    const conflict = (reason: string) => new ApiError('CONFLICT', 409, 'x', { reason });
    expect(peopleErrorKey(conflict('EMAIL_TAKEN'))).toBe('admin.users.emailTaken');
    expect(peopleErrorKey(conflict('CONTRACTOR_ACCOUNT'))).toBe('mobilePeople.contractorAccount');
    expect(peopleErrorKey(new ApiError('NETWORK', 0))).toBe('errors.NETWORK');
    expect(peopleErrorKey(new Error('x'))).toBe('errors.INTERNAL');
    expect(sitesErrorKey(new ApiError('NOT_FOUND', 404))).toBe(
      'supervisorSites.errors.notSupervisor',
    );
    expect(sitesErrorKey(new ApiError('VALIDATION_FAILED', 422))).toBe(
      'supervisorSites.errors.foreignSite',
    );
  });

  it('offers only active non-admin users, and searches name or email', () => {
    const list = [
      user({ id: U2, displayName: 'Zed', isActive: false }),
      user({ id: U3, displayName: 'Boss', isAdmin: true }),
      user(),
    ];
    expect(assignableUsers(list).map((item) => item.displayName)).toEqual(['Ali']);
    expect(matchesSearch(user(), 'EXAMPLE')).toBe(true);
    expect(matchesSearch(user(), 'nobody')).toBe(false);
  });

  it('orders the team PM, QC, supervisor', () => {
    const rows = sortAssignments([
      assignment({ id: 'c', role: 'supervisor' }),
      assignment({ id: 'a', role: 'pm' }),
      assignment({ id: 'b', role: 'qc' }),
    ]);
    expect(rows.map((row) => row.role)).toEqual(['pm', 'qc', 'supervisor']);
  });

  it('groups sites by work order and toggles one in the API order', () => {
    expect(groupSitesByWorkOrder(SITES.sites)).toHaveLength(1);
    expect(toggleSite([S2], S1, SITES.sites)).toEqual([S1, S2]);
    expect(toggleSite([S1, S2], S1, SITES.sites)).toEqual([S2]);
  });
});
