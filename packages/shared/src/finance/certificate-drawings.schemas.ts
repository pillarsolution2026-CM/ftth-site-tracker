import { z } from 'zod';
import { AsBuiltExportSchema } from '../asbuilt/asbuilt.schemas.js';
import type { DrawingKind } from '../cad/drawing-kind.schemas.js';

/**
 * ADR-097: the drawings of a client certificate. Issuing or revising it freezes, for every drawing
 * it takes something from, what the drawing shows: the elements of the certificate with their
 * As-Built numbers and executed dimensions, on a copy of the original. The CAD worker writes the
 * DXF from that, so the file never changes afterwards, whatever is recorded later.
 *
 * Permissions: read and download certificates:read, retry certificates:write.
 */

/** GET …/certificates/:certificateId/drawings?version= */
export const CertificateDrawingsQuerySchema = z.object({
  /** A frozen version; the latest when omitted. */
  version: z.coerce.number().int().min(1).optional(),
});
export type CertificateDrawingsQuery = z.infer<typeof CertificateDrawingsQuerySchema>;

/** The latest file of each drawing, by site, the General first. [] on a draft: none is frozen. */
export const CertificateDrawingListResponseSchema = z.object({
  version: z.number().int().min(1),
  items: z.array(AsBuiltExportSchema),
});
export type CertificateDrawingListResponse = z.infer<typeof CertificateDrawingListResponseSchema>;

/** A file waiting this long was never handed to the worker (technical value). */
export const CERTIFICATE_DRAWING_STUCK_MS = 10 * 60_000;

/** Whether the file may be asked for again: it failed, or it waits for a job that never came. */
export const canRetryDrawing = (
  file: { readonly status: string; readonly requestedAt: string },
  now: Date,
): boolean =>
  file.status === 'failed' ||
  (file.status === 'queued' &&
    now.getTime() - Date.parse(file.requestedAt) >= CERTIFICATE_DRAWING_STUCK_MS);

/**
 * `details.reason` of 409 CONFLICT:
 * - NOT_READY: the file is not written yet, or its writing failed (`details.status`).
 * - NOT_FAILED: only the latest file of a drawing is written again, and only when
 *   `canRetryDrawing` says so.
 * - VERSION_NOT_FOUND: `?version=` is above the latest frozen version.
 */
export const CERTIFICATE_DRAWING_CONFLICT_REASONS = [
  'NOT_READY',
  'NOT_FAILED',
  'VERSION_NOT_FOUND',
] as const;
export type CertificateDrawingConflictReason =
  (typeof CERTIFICATE_DRAWING_CONFLICT_REASONS)[number];

/** ASCII only: certificate-{number}-v{version}-{general|secondary}-{8 of the file's id}.dxf */
export function certificateDrawingFileName(
  certificateNumber: string | number,
  version: number,
  kind: DrawingKind,
  exportId: string,
): string {
  return `certificate-${String(certificateNumber)}-v${String(version)}-${kind}-${exportId.slice(0, 8).toLowerCase()}.dxf`;
}
