import type { Role } from './roles.js';

/**
 * Permission strings checked by the API guard (`RequirePermission`) and used by web/mobile to hide actions.
 * ASSUMPTION (ADR-011, to be confirmed by the owner): see ROLE_PERMISSIONS.
 */
export const PERMISSIONS = [
  'work_orders:read',
  'work_orders:write',
  'cad_files:read',
  'cad_files:write',
  'design:read',
  'design:write',
  /** Read execution updates (Phase 3). */
  'execution:read',
  /** Record execution updates from the mobile app (Phase 3). ASSUMPTION: supervisor, pm, admin. */
  'execution:write',
  /** Read the contract and BOQ of the project (Phase 2, ADR-027): admin and pm only (owner). */
  'contract:read',
  /** Read the project's subcontractors, their lines and prices (ADR-036): admin and pm (owner). */
  'contractors:read',
  /** Give supervisors their sites of the work order (ADR-054): admin and pm (owner 2026-11-21). */
  'supervisor_sites:manage',
  /** See As-Built edits and state (Phase 4, ADR-030). Zone-scoped for supervisors. */
  'asbuilt:read',
  /** Record As-Built edits from the mobile app. ASSUMPTION: supervisor, pm, admin. */
  'asbuilt:write',
  /** Approve or reject As-Built edits. ASSUMPTION (most restrictive reading of the plan): qc, pm, admin; never one's own edit. */
  'asbuilt:review',
  /** Request and download the As-Built DXF. ASSUMPTION: pm and admin only. */
  'asbuilt:export',
  /**
   * Approve, reject or return execution update lines (ADR-063, owner 2026-11-28): qc, pm, admin,
   * one level; one's own work may be approved.
   */
  'execution:review',
  /** Read the takeoff and the client / contractor certificates (ADR-063): admin and pm (prices). */
  'certificates:read',
  /** Make, issue, revise certificates and record the client's approval (ADR-063): admin and pm. */
  'certificates:write',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ: readonly Permission[] = [
  'work_orders:read',
  'cad_files:read',
  'design:read',
  'execution:read',
  'asbuilt:read',
];

/** Role → permissions inside a project. Platform admins (`isAdmin`) always pass. */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  admin: PERMISSIONS,
  pm: PERMISSIONS,
  qc: [...READ, 'asbuilt:review', 'execution:review'],
  /**
   * ADR-054 (security review H1): a supervisor works only through the phone (sync and As-Built,
   * both filtered by his sites). He no longer reads project-wide routes (work orders, CAD files,
   * revisions, tiles), which would show other sites' drawings and names.
   */
  supervisor: ['execution:read', 'execution:write', 'asbuilt:read', 'asbuilt:write'],
  contractor: [],
};

/** True when any of the user's roles in the project grants the permission. */
export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}
