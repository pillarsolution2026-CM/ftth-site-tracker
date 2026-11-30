import { z } from 'zod';
import { addExact } from '../common/exact-decimal.js';
import { DecimalStringSchema } from '../common/decimal.js';
import {
  MATERIAL_KINDS,
  MaterialKindSchema,
  type MaterialKind,
} from '../materials/material-rules.js';

/**
 * «كشف المهمات المستخدمة بالمستخلص» (ADR-065 part 7-C): the materials of a client certificate.
 *
 * - It takes the APPROVED material lines of the updates its scope picks (same picks as the works:
 *   cabinet or Main element, and its civil / installation part by the update's work type) that are
 *   in no other issued certificate (latest version). Whole lines: materials have no work-order cap
 *   and no price.
 * - Issuing or revising freezes them with that version; a draft shows them live.
 * - A material line in a certificate in force is locked (`LINE_IN_CERTIFICATE` on its review).
 * - A scope with no approved material still issues: materials never block a certificate.
 */
export const CertificateMaterialRowSchema = z.object({
  name: z.string(),
  unit: z.string(),
  kind: MaterialKindSchema,
  quantity: DecimalStringSchema,
});
export type CertificateMaterialRow = z.infer<typeof CertificateMaterialRowSchema>;

/**
 * GET /projects/:projectId/certificates/:certificateId/materials[?version=n]
 * (`certificates:read`). 409 as the takeoff sheets: VERSION_NOT_FOUND.
 */
export const CertificateMaterialsResponseSchema = z.object({
  /** Null = the draft's live rows. */
  version: z.number().int().min(1).nullable(),
  rows: z.array(CertificateMaterialRowSchema),
  /** Material lines of the scope still pending or returned now: not in the sheet (a warning). */
  notAccepted: z.number().int().min(0),
});
export type CertificateMaterialsResponse = z.infer<typeof CertificateMaterialsResponseSchema>;

/** GET …/certificates/:certificateId/materials.xlsx[?version=n]: NOTHING_OF_KIND when it has none. */
export const CERTIFICATE_MATERIALS_CONFLICT_REASONS = [
  'NOT_ISSUED',
  'VERSION_NOT_FOUND',
  'NOTHING_OF_KIND',
] as const;
export type CertificateMaterialsConflictReason =
  (typeof CERTIFICATE_MATERIALS_CONFLICT_REASONS)[number];

export const certificateMaterialsFileName = (number: number, version: number): string =>
  `certificate-${String(number)}-v${String(version)}-materials.xlsx`;

export interface CertificateMaterialLine {
  nameKey: string;
  name: string;
  unit: string;
  kind: MaterialKind;
  quantity: string;
}

/**
 * One row per material name and unit, summed exactly; in the order of the kinds, then as first
 * recorded. The name printed is the first one recorded.
 */
export function certificateMaterialRows(
  lines: readonly CertificateMaterialLine[],
): CertificateMaterialRow[] {
  const rows = new Map<string, CertificateMaterialRow>();
  for (const line of lines) {
    const key = JSON.stringify([line.nameKey, line.unit]);
    const row = rows.get(key);
    if (row) row.quantity = addExact(row.quantity, line.quantity);
    else {
      rows.set(key, {
        name: line.name,
        unit: line.unit,
        kind: line.kind,
        quantity: addExact(line.quantity),
      });
    }
  }
  return [...rows.values()].sort(
    (a, b) => MATERIAL_KINDS.indexOf(a.kind) - MATERIAL_KINDS.indexOf(b.kind),
  );
}
