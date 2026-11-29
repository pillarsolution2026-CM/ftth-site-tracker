import { z } from 'zod';

/**
 * Takeoff sheets of a client certificate (ADR-063 part 5-B, owner 2026-11-17 / 2026-11-29).
 *
 * GET /projects/:projectId/certificates/:certificateId/sheets/:kind.xlsx[?version=n] — one Excel
 * workbook per kind, made from the frozen sources (execution lines) of an issued version, never
 * recomputed:
 * - `civil` («أعمال مدنية»): per Secondary cabinet, one page per «مسار في الكابينة» (the routes
 *   reached from one route leaving the cabinet), rows route point to point (Cab → CN → Box,
 *   CN → CN); the cabinet page has one row per route page, the cabinet's own row, then its total.
 * - `installation` («تركيبات»): per Secondary cabinet, rows Cab → the element (Box N), pages split
 *   by what fits on one A4 sheet, each with its total; the cabinet page has one row per page, the
 *   cabinet's own row, then its total.
 * Both: work recorded on the cabinet itself is its own row «الكابينة» (owner 2026-11-29); work on
 * a box / joint / room sits on the row of the route that reaches it; only the item columns used on
 * a page are printed; the General drawings are the «رئيسي» sheet (rows point to point, A4 pages);
 * the «الإجمالي» sheet has one row per cabinet, the «رئيسي» row and any client cut added back,
 * and its total equals the certificate lines of that kind. Planning lines are not in these sheets.
 */
export const TAKEOFF_SHEET_KINDS = ['civil', 'installation'] as const;
export const TakeoffSheetKindSchema = z.enum(TAKEOFF_SHEET_KINDS);
export type TakeoffSheetKind = z.infer<typeof TakeoffSheetKindSchema>;

export const TakeoffSheetsParamsSchema = z.object({ kind: TakeoffSheetKindSchema });
export type TakeoffSheetsParams = z.infer<typeof TakeoffSheetsParamsSchema>;

export const TakeoffSheetsQuerySchema = z.object({
  version: z.coerce.number().int().min(1).optional(),
});
export type TakeoffSheetsQuery = z.infer<typeof TakeoffSheetsQuerySchema>;

/**
 * `details.reason` of 409 CONFLICT:
 * - NOT_ISSUED: a draft has no frozen sources yet.
 * - VERSION_NOT_FOUND: `?version=` is above the latest frozen version.
 * - NOTHING_OF_KIND: the version holds no line of this kind (no civil / no installation work).
 */
export const TAKEOFF_SHEETS_CONFLICT_REASONS = [
  'NOT_ISSUED',
  'VERSION_NOT_FOUND',
  'NOTHING_OF_KIND',
] as const;
export type TakeoffSheetsConflictReason = (typeof TAKEOFF_SHEETS_CONFLICT_REASONS)[number];

/** File name of one sheet: certificate-{number}-v{version}-civil.xlsx / -installations.xlsx. */
export function takeoffSheetsFileName(
  kind: TakeoffSheetKind,
  certificateNumber: string | number,
  version: number,
): string {
  const suffix = kind === 'civil' ? 'civil' : 'installations';
  return `certificate-${String(certificateNumber)}-v${String(version)}-${suffix}.xlsx`;
}
