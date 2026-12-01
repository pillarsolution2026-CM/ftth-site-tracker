import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ResolveProjectAccessUseCase } from '../application/resolve-project-access.use-case.js';
import { InMemoryMemberships, InMemoryUsers } from '../testing/in-memory.js';
import type { AuthenticatedRequest } from './auth-request.js';
import { ProjectScopeGuard } from './project-scope.guard.js';

const USER = '11111111-1111-4111-8111-111111111111';
const PROJECT_A = '22222222-2222-4222-8222-222222222222';
const PROJECT_B = '33333333-3333-4333-8333-333333333333';
const SITE_1 = '44444444-4444-4444-8444-444444444444';
const SITE_2 = '55555555-5555-4555-8555-555555555555';

function contextFor(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

const ADMIN_USER = {
  id: USER,
  email: 'a@x.test',
  displayName: 'A',
  passwordHash: 'x',
  locale: 'ar' as const,
  isAdmin: true,
  isActive: true,
};

function guardWith(
  rows: ConstructorParameters<typeof InMemoryMemberships>[0],
  users: ConstructorParameters<typeof InMemoryUsers>[0] = [ADMIN_USER],
) {
  return new ProjectScopeGuard(
    new ResolveProjectAccessUseCase(new InMemoryMemberships(rows), new InMemoryUsers(users)),
  );
}

function requestFor(projectId: string, isAdmin = false): Partial<AuthenticatedRequest> {
  return { auth: { sub: USER, isAdmin }, params: { projectId } };
}

describe('ProjectScopeGuard', () => {
  it('allows a member and exposes role and sites on the request', async () => {
    const guard = guardWith([
      {
        userId: USER,
        projectId: PROJECT_A,
        projectName: 'A',
        role: 'supervisor',
        siteIds: [SITE_1],
      },
      {
        userId: USER,
        projectId: PROJECT_A,
        projectName: 'A',
        role: 'supervisor',
        siteIds: [SITE_2],
      },
    ]);
    const request = requestFor(PROJECT_A);

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.projectAccess).toEqual({
      projectId: PROJECT_A,
      roles: ['supervisor'],
      scope: { kind: 'sites', siteIds: [SITE_1, SITE_2] },
      grants: [
        { role: 'supervisor', siteIds: [SITE_1] },
        { role: 'supervisor', siteIds: [SITE_2] },
      ],
    });
  });

  it('gives project-wide roles the whole project', async () => {
    const guard = guardWith([
      { userId: USER, projectId: PROJECT_A, projectName: 'A', role: 'pm', siteIds: [] },
    ]);
    const request = requestFor(PROJECT_A);

    await guard.canActivate(contextFor(request));
    expect(request.projectAccess?.scope).toEqual({ kind: 'project' });
  });

  it('lets a supervisor without sites in (he sees nothing, so the phone can say so)', async () => {
    const guard = guardWith([
      { userId: USER, projectId: PROJECT_A, projectName: 'A', role: 'supervisor', siteIds: [] },
    ]);
    const request = requestFor(PROJECT_A);
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.projectAccess?.scope).toEqual({ kind: 'sites', siteIds: [] });
  });

  it('fails closed: a retired project contractor assignment grants nothing', async () => {
    const guard = guardWith([
      { userId: USER, projectId: PROJECT_A, projectName: 'A', role: 'contractor', siteIds: [] },
    ]);
    await expect(guard.canActivate(contextFor(requestFor(PROJECT_A)))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('merges the sites of two supervisor rows of the same user', async () => {
    const guard = guardWith([
      {
        userId: USER,
        projectId: PROJECT_A,
        projectName: 'A',
        role: 'supervisor',
        siteIds: [SITE_1],
      },
      {
        userId: USER,
        projectId: PROJECT_A,
        projectName: 'A',
        role: 'supervisor',
        siteIds: [SITE_1, SITE_2],
      },
    ]);
    const request = requestFor(PROJECT_A);
    await guard.canActivate(contextFor(request));
    expect(request.projectAccess?.scope).toEqual({ kind: 'sites', siteIds: [SITE_1, SITE_2] });
  });

  it('rejects a non-member with FORBIDDEN', async () => {
    const guard = guardWith([
      { userId: USER, projectId: PROJECT_A, projectName: 'A', role: 'pm', siteIds: [] },
    ]);

    await expect(guard.canActivate(contextFor(requestFor(PROJECT_B)))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('does not leak other users memberships', async () => {
    const guard = guardWith([
      { userId: 'someone-else', projectId: PROJECT_A, projectName: 'A', role: 'pm', siteIds: [] },
    ]);

    await expect(guard.canActivate(contextFor(requestFor(PROJECT_A)))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('lets a platform admin through without an assignment', async () => {
    const guard = guardWith([]);
    const request = requestFor(PROJECT_B, true);

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.projectAccess?.roles).toEqual(['admin']);
  });

  it('rejects a malformed projectId with VALIDATION_FAILED', async () => {
    const guard = guardWith([]);

    await expect(guard.canActivate(contextFor(requestFor('not-a-uuid')))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('rejects when JwtAuthGuard has not run', async () => {
    const guard = guardWith([]);

    await expect(
      guard.canActivate(contextFor({ params: { projectId: PROJECT_A } })),
    ).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
  });

  it('follows the live standing, not the token: a demoted admin is no admin on the request', async () => {
    const guard = guardWith(
      [{ userId: USER, projectId: PROJECT_A, projectName: 'A', role: 'qc', siteIds: [] }],
      [{ ...ADMIN_USER, isAdmin: false }],
    );
    const request = requestFor(PROJECT_A, true);
    await guard.canActivate(contextFor(request));
    expect(request.auth?.isAdmin).toBe(false);
    expect(request.projectAccess?.roles).toEqual(['qc']);
  });

  it('refuses a deactivated admin with a live token', async () => {
    const guard = guardWith([], [{ ...ADMIN_USER, isActive: false }]);
    await expect(guard.canActivate(contextFor(requestFor(PROJECT_A, true)))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('keeps a live admin an admin on the request', async () => {
    const request = requestFor(PROJECT_A, true);
    await guardWith([]).canActivate(contextFor(request));
    expect(request.auth?.isAdmin).toBe(true);
  });
});
