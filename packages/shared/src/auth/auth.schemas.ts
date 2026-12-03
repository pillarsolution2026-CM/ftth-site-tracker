import { z } from 'zod';
import { RoleSchema } from './roles.js';

export const LoginRequestSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(32).max(512),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const TokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  /** Access token lifetime in seconds. */
  expiresIn: z.number().int().positive(),
});
export type TokenPair = z.infer<typeof TokenPairSchema>;

export const ProjectMembershipSchema = z.object({
  projectId: z.uuid(),
  projectName: z.string(),
  role: RoleSchema,
  /** Retired with zones (ADR-054): always empty. */
  zoneIds: z.array(z.uuid()),
  /** A supervisor's sites (ADR-054); empty for project-wide roles. */
  siteIds: z.array(z.uuid()).default([]),
});
export type ProjectMembership = z.infer<typeof ProjectMembershipSchema>;

export const MeResponseSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  locale: z.enum(['ar', 'en', 'fr']),
  isAdmin: z.boolean(),
  memberships: z.array(ProjectMembershipSchema),
  /**
   * Set for a contractor login account (ADR-053): it holds no membership and sees only
   * GET /contractor/me. Null for every other user.
   */
  contractor: z.object({ id: z.uuid(), name: z.string() }).nullable().default(null),
  /**
   * Every project, for a platform admin (ADR-073): the phone lists them so an admin can open any
   * project with no assignment. Empty for every other user; absent from older servers.
   */
  adminProjects: z.array(z.object({ projectId: z.uuid(), projectName: z.string() })).optional(),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** Claims carried inside the access token. Kept minimal: memberships are resolved per request. */
export const AccessTokenClaimsSchema = z.object({
  sub: z.uuid(),
  isAdmin: z.boolean(),
});
export type AccessTokenClaims = z.infer<typeof AccessTokenClaimsSchema>;
