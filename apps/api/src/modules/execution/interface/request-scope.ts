import type { Permission } from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import { scopeForPermission } from '../../identity/domain/membership.js';
import type { AuthenticatedRequest } from '../../identity/interface/auth-request.js';
import type { ExecutionScope } from '../application/ports.js';

/** The caller's reach for `permission` (a supervisor: his sites only, ADR-054). */
export function scopeOf(request: AuthenticatedRequest, permission: Permission): ExecutionScope {
  const access = request.projectAccess;
  if (!access) throw new AppError('FORBIDDEN', 'No access to this project');
  const scope = scopeForPermission(access, permission, request.auth?.isAdmin === true);
  if (!scope) throw new AppError('FORBIDDEN', 'Your role does not allow this action');
  return scope.kind === 'project' ? { kind: 'project' } : { kind: 'sites', siteIds: scope.siteIds };
}

/** `scopeOf`, null when the caller's roles do not grant `permission`. */
export function optionalScopeOf(
  request: AuthenticatedRequest,
  permission: Permission,
): ExecutionScope | null {
  try {
    return scopeOf(request, permission);
  } catch (error) {
    if (error instanceof AppError && error.code === 'FORBIDDEN') return null;
    throw error;
  }
}

/** UUIDs are compared as text in SQL results: one canonical case. */
export const canonical = (uuid: string): string => uuid.toLowerCase();
