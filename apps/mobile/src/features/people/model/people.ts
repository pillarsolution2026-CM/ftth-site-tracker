import {
  CreateUserRequestSchema,
  type AdminUser,
  type Assignment,
  type CreateUserRequest,
  type Locale,
  type MeResponse,
  type SupervisorSitesSite,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';

/**
 * Who sees «فريق المشروع» on a project (ADR-074 part 3-A): a platform admin (team and sites) or
 * the project's admin / PM (sites only: `supervisor_sites:manage`). The server checks every call.
 */
export function mayManageTeam(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  return me.memberships.some(
    (membership) =>
      membership.projectId === projectId &&
      (membership.role === 'admin' || membership.role === 'pm'),
  );
}

// ---------- errors ----------

/** `details.reason` values the admin routes answer, in words (same texts as the web). */
const REASON_KEYS: Readonly<Record<string, MessageKey>> = {
  EMAIL_TAKEN: 'admin.users.emailTaken',
  ALREADY_ASSIGNED: 'admin.assignments.alreadyAssigned',
  USER_INACTIVE: 'admin.assignments.userInactive',
  USER_IS_ADMIN: 'admin.assignments.userIsAdmin',
  CONTRACTOR_ACCOUNT: 'mobilePeople.contractorAccount',
  SITE_NOT_IN_PROJECT: 'supervisorSites.errors.foreignSite',
};

/** The message of a failed users / team call: its reason when known, else its error code. */
export function peopleErrorKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  if (typeof reason === 'string' && REASON_KEYS[reason]) return REASON_KEYS[reason];
  return `errors.${error.code}`;
}

/** A failed supervisor-sites save: 404 = not a supervisor here, 422 = a site of another project. */
export function sitesErrorKey(error: unknown): MessageKey {
  if (error instanceof ApiError && error.status === 404) {
    return 'supervisorSites.errors.notSupervisor';
  }
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    return 'supervisorSites.errors.foreignSite';
  }
  return peopleErrorKey(error);
}

// ---------- new user ----------

export type UserField = 'email' | 'displayName' | 'password';
export interface UserFormValues {
  email: string;
  displayName: string;
  password: string;
  locale: Locale;
}

const USER_MESSAGES: Record<UserField, MessageKey> = {
  email: 'admin.validation.email',
  displayName: 'validation.required',
  password: 'admin.validation.password',
};

/** The web's checks (`CreateUserRequestSchema`): the request, or one message per wrong field. */
export function validateUserForm(
  values: UserFormValues,
):
  | { ok: true; payload: CreateUserRequest }
  | { ok: false; errors: Partial<Record<UserField, MessageKey>> } {
  const parsed = CreateUserRequestSchema.safeParse({ ...values, email: values.email.trim() });
  if (parsed.success) return { ok: true, payload: parsed.data };
  const errors: Partial<Record<UserField, MessageKey>> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (field === 'email' || field === 'displayName' || field === 'password') {
      errors[field] ??= USER_MESSAGES[field];
    }
  }
  return { ok: false, errors };
}

/** Users first by state (active first), then by name. */
export function sortUsers(users: readonly AdminUser[]): AdminUser[] {
  return [...users].sort(
    (a, b) => Number(b.isActive) - Number(a.isActive) || a.displayName.localeCompare(b.displayName),
  );
}

/**
 * Users the admin may put on the project: active, not a platform admin (they see every project
 * already). Contractor accounts are refused by the server (CONTRACTOR_ACCOUNT).
 */
export function assignableUsers(users: readonly AdminUser[]): AdminUser[] {
  return sortUsers(users).filter((user) => user.isActive && !user.isAdmin);
}

/** Lower-case text match on name or email; an empty search keeps everyone. */
export function matchesSearch(user: Pick<AdminUser, 'displayName' | 'email'>, search: string) {
  const needle = search.trim().toLowerCase();
  if (needle === '') return true;
  return (
    user.displayName.toLowerCase().includes(needle) || user.email.toLowerCase().includes(needle)
  );
}

/** Team rows by role (PM, QC, supervisor), then by name. */
export function sortAssignments(items: readonly Assignment[]): Assignment[] {
  const order: Record<string, number> = { pm: 0, qc: 1, supervisor: 2 };
  return [...items].sort(
    (a, b) =>
      (order[a.role] ?? 9) - (order[b.role] ?? 9) ||
      a.userDisplayName.localeCompare(b.userDisplayName),
  );
}

// ---------- supervisor sites ----------

export interface SiteGroup {
  workOrderId: string;
  workOrderNumber: string;
  sites: SupervisorSitesSite[];
}

/** Sites grouped by work order, keeping the order the API sent (as the web). */
export function groupSitesByWorkOrder(sites: readonly SupervisorSitesSite[]): SiteGroup[] {
  const groups = new Map<string, SiteGroup>();
  for (const site of sites) {
    const group = groups.get(site.workOrderId);
    if (group) group.sites.push(site);
    else
      groups.set(site.workOrderId, {
        workOrderId: site.workOrderId,
        workOrderNumber: site.workOrderNumber,
        sites: [site],
      });
  }
  return [...groups.values()];
}

export function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Adds or removes one site, keeping the API's site order. */
export function toggleSite(
  picked: readonly string[],
  siteId: string,
  order: readonly SupervisorSitesSite[],
): string[] {
  const next = picked.includes(siteId) ? picked.filter((id) => id !== siteId) : [...picked, siteId];
  const position = new Map(order.map((site, index) => [site.siteId, index]));
  return next.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
}
