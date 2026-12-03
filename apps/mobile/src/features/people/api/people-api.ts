import {
  AdminUserSchema,
  AssignmentListResponseSchema,
  AssignmentSchema,
  SupervisorSitesResponseSchema,
  SupervisorWithSitesSchema,
  UserListResponseSchema,
  type AdminUser,
  type AssignableRole,
  type Assignment,
  type AssignmentListResponse,
  type CreateUserRequest,
  type SupervisorSitesResponse,
  type SupervisorWithSites,
  type UserListResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';

/** A 204 No Content answer: nothing to read. */
const NO_CONTENT = { parse: (): null => null };

/**
 * Users, project teams and supervisor sites on the phone (ADR-074 part 3-A), with the web's
 * routes. The server checks every call: `/admin/*` is platform-admin only, supervisor sites need
 * `supervisor_sites:manage` (admin, PM).
 */
export function createPeopleApi(auth: Pick<AuthApi, 'call'>) {
  return {
    listUsers: (): Promise<UserListResponse> => auth.call('/admin/users', UserListResponseSchema),
    createUser: (body: CreateUserRequest): Promise<AdminUser> =>
      auth.call('/admin/users', AdminUserSchema, { method: 'POST', body }),
    setUserActive: (userId: string, active: boolean): Promise<AdminUser> =>
      auth.call(`/admin/users/${userId}/${active ? 'reactivate' : 'deactivate'}`, AdminUserSchema, {
        method: 'POST',
      }),

    listAssignments: (projectId: string): Promise<AssignmentListResponse> =>
      auth.call(`/admin/projects/${projectId}/assignments`, AssignmentListResponseSchema),
    assign: (projectId: string, userId: string, role: AssignableRole): Promise<Assignment> =>
      auth.call(`/admin/projects/${projectId}/assignments`, AssignmentSchema, {
        method: 'POST',
        body: { userId, role, zoneId: null },
      }),
    unassign: (projectId: string, assignmentId: string): Promise<null> =>
      auth.call(`/admin/projects/${projectId}/assignments/${assignmentId}`, NO_CONTENT, {
        method: 'DELETE',
      }),

    supervisorSites: (projectId: string): Promise<SupervisorSitesResponse> =>
      auth.call(`/projects/${projectId}/supervisor-sites`, SupervisorSitesResponseSchema),
    replaceSupervisorSites: (
      projectId: string,
      userId: string,
      siteIds: string[],
    ): Promise<SupervisorWithSites> =>
      auth.call(`/projects/${projectId}/supervisors/${userId}/sites`, SupervisorWithSitesSchema, {
        method: 'PUT',
        body: { siteIds },
      }),
  };
}

export type PeopleApi = ReturnType<typeof createPeopleApi>;
