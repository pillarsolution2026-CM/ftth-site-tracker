import { hasPermission, type MeResponse, type Permission, type Role } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';

export type ProjectAccess =
  | {
      status: 'member';
      projectId: string;
      projectName: string | null;
      roles: Role[];
      isAdmin: boolean;
    }
  | { status: 'not_member' };

/** Roles of the signed-in user in one project. Platform admins pass even without a membership. */
export function resolveProjectAccess(me: MeResponse, projectId: string): ProjectAccess {
  const memberships = me.memberships.filter((membership) => membership.projectId === projectId);
  if (memberships.length === 0 && !me.isAdmin) return { status: 'not_member' };
  return {
    status: 'member',
    projectId,
    projectName: memberships[0]?.projectName ?? null,
    roles: memberships.map((membership) => membership.role),
    isAdmin: me.isAdmin,
  };
}

/** UI hint only; the API stays the authority. */
export function can(access: ProjectAccess, permission: Permission): boolean {
  if (access.status !== 'member') return false;
  return access.isAdmin || hasPermission(access.roles, permission);
}

export interface NavItem {
  id:
    | 'workOrders'
    | 'cadFiles'
    | 'designRevisions'
    | 'contract'
    | 'contractors'
    | 'asbuilt'
    | 'record'
    | 'updates'
    | 'crossConnection'
    | 'supervisorSites';
  labelKey: MessageKey;
  /** Path below `/{locale}/projects/{projectId}`. */
  segment: string;
  permission: Permission;
}

/** Later phases append their screens here. */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'workOrders',
    labelKey: 'nav.workOrders',
    segment: 'work-orders',
    permission: 'work_orders:read',
  },
  { id: 'cadFiles', labelKey: 'nav.cadFiles', segment: 'cad-files', permission: 'cad_files:read' },
  {
    id: 'designRevisions',
    labelKey: 'nav.designRevisions',
    segment: 'design-revisions',
    permission: 'design:read',
  },
  // The PM (and the platform admin) read the contract and BOQ of the project (ADR-027).
  { id: 'contract', labelKey: 'nav.contract', segment: 'contract', permission: 'contract:read' },
  // Subcontractors, their lines and prices (ADR-036): admin and pm.
  {
    id: 'contractors',
    labelKey: 'nav.contractors',
    segment: 'contractors',
    permission: 'contractors:read',
  },
  // ADR-067: recording work on the web, the same system as the phone (supervisor, pm, admin).
  {
    id: 'record',
    labelKey: 'nav.record',
    segment: 'record',
    permission: 'execution:write',
  },
  // ADR-059: read-only list of the recorded work (a supervisor: his sites only).
  {
    id: 'updates',
    labelKey: 'nav.updates',
    segment: 'updates',
    permission: 'execution:read',
  },
  // ADR-068: the cross-connection sheet of each cabinet, read live (a supervisor: his sites only).
  {
    id: 'crossConnection',
    labelKey: 'nav.crossConnection',
    segment: 'cross-connection',
    permission: 'execution:read',
  },
  // Phase 4: review of the As-Built edits recorded on the phones (and the DXF export).
  {
    id: 'asbuilt',
    labelKey: 'asbuiltReview.nav',
    segment: 'asbuilt',
    permission: 'asbuilt:read',
  },
  // ADR-054: the PM (and the admin) give each supervisor his sites.
  {
    id: 'supervisorSites',
    labelKey: 'nav.supervisorSites',
    segment: 'supervisor-sites',
    permission: 'supervisor_sites:manage',
  },
];

export function visibleNavItems(access: ProjectAccess): NavItem[] {
  return NAV_ITEMS.filter((item) => can(access, item.permission));
}

export function projectBasePath(locale: string, projectId: string): string {
  return `/${locale}/projects/${projectId}`;
}

/** Where a project link should land: the first section the user may read. */
export function firstSectionPath(locale: string, access: ProjectAccess): string | null {
  const first = visibleNavItems(access)[0];
  return first && access.status === 'member'
    ? `${projectBasePath(locale, access.projectId)}/${first.segment}`
    : null;
}
