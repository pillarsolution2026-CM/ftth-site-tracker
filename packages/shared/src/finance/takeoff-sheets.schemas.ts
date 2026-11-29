import { z } from 'zod';

/** The takeoff sheets (حصر) of an issued certificate version: civil works and installations. */
export const TAKEOFF_SHEET_KINDS = ['civil', 'installation'] as const;
export const TakeoffSheetKindSchema = z.enum(TAKEOFF_SHEET_KINDS);
export type TakeoffSheetKind = z.infer<typeof TakeoffSheetKindSchema>;

/** 409 `details.reason` of the takeoff-sheets download. */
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
