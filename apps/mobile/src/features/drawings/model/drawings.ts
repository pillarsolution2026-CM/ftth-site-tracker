import type {
  CadFileStatus,
  CadFileSummary,
  DrawingKind,
  MeResponse,
  SiteDrawing,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { ApiError } from '../../auth/api/api-client';

/** The extensions the server reads (ADR-013). */
export const CAD_EXTENSIONS = ['dwg', 'dxf'] as const;

const rolesIn = (me: Pick<MeResponse, 'memberships'>, projectId: string) =>
  me.memberships.filter((membership) => membership.projectId === projectId).map((m) => m.role);

/** «الرسومات» opens for whoever reads the project's drawings: admin, PM, QC (`cad_files:read`). */
export function mayReadDrawings(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  return rolesIn(me, projectId).some((role) => role === 'admin' || role === 'pm' || role === 'qc');
}

/** Upload, link and withdraw: admin and PM (`cad_files:write`, `design:write`). */
export function mayWriteDrawings(
  me: Pick<MeResponse, 'isAdmin' | 'memberships'>,
  projectId: string,
): boolean {
  if (me.isAdmin) return true;
  return rolesIn(me, projectId).some((role) => role === 'admin' || role === 'pm');
}

/** While the server reads a file, the screen asks again. */
export const isBusyStatus = (status: CadFileStatus): boolean =>
  status === 'uploaded' || status === 'queued' || status === 'processing';

export function statusTone(status: CadFileStatus): 'neutral' | 'brand' | 'success' | 'danger' {
  if (status === 'processed') return 'success';
  if (status === 'failed') return 'danger';
  return isBusyStatus(status) ? 'brand' : 'neutral';
}

/** «الرئيسي» or «ثانوي n». */
export function drawingLabel(
  drawing: Pick<SiteDrawing, 'kind' | 'ordinal'>,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): string {
  return drawing.kind === 'general'
    ? t('siteDrawings.label.general')
    : t('siteDrawings.label.secondary', { n: drawing.ordinal });
}

/** The publishing state of a drawing, as the web words it. */
export function drawingStateKey(drawing: SiteDrawing): {
  key: MessageKey;
  params?: Record<string, number>;
} {
  if (drawing.openRevision) return { key: `siteDrawings.state.${drawing.openRevision.status}` };
  if (drawing.latestPublished) {
    return { key: 'siteDrawings.state.published', params: { n: drawing.latestPublished.revNo } };
  }
  return { key: 'siteDrawings.state.not_built' };
}

/** Kinds a site still lacks: one General and at least one Secondary. */
export function missingKinds(drawings: readonly SiteDrawing[]): DrawingKind[] {
  const missing: DrawingKind[] = [];
  if (!drawings.some((drawing) => drawing.kind === 'general')) missing.push('general');
  if (!drawings.some((drawing) => drawing.kind === 'secondary')) missing.push('secondary');
  return missing;
}

/** Each current file by id, for its reading status. */
export function filesById(files: readonly CadFileSummary[]): Map<string, CadFileSummary> {
  return new Map(files.map((file) => [file.id, file]));
}

/** Readable size: KB under 1 MB, else MB with one decimal. */
export function sizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- the upload choice ----------

export type UploadTarget =
  | { target: 'new_drawing'; kind: DrawingKind }
  | { target: 'new_version'; kind: DrawingKind; drawingId: string };

/**
 * What can be uploaded into a site: its General (only when it has none), a new Secondary, or a
 * new version of any of its drawings. A second General is refused by the server (GENERAL_EXISTS).
 */
export function uploadTargets(drawings: readonly SiteDrawing[]): UploadTarget[] {
  const targets: UploadTarget[] = [];
  if (!drawings.some((drawing) => drawing.kind === 'general')) {
    targets.push({ target: 'new_drawing', kind: 'general' });
  }
  targets.push({ target: 'new_drawing', kind: 'secondary' });
  for (const drawing of drawings) {
    targets.push({ target: 'new_version', kind: drawing.kind, drawingId: drawing.id });
  }
  return targets;
}

export const targetKey = (target: UploadTarget): string =>
  target.target === 'new_version' ? target.drawingId : `new-${target.kind}`;

// ---------- errors ----------

const UPLOAD_REASONS = [
  'GENERAL_EXISTS',
  'SITE_NOT_FOUND',
  'DRAWING_NOT_IN_SITE',
  'DRAWING_UNASSIGNED',
] as const;
const ASSIGN_REASONS = ['GENERAL_EXISTS', 'SITE_NOT_FOUND', 'ALREADY_ASSIGNED'] as const;

const detailsOf = (error: unknown): Record<string, unknown> =>
  error instanceof ApiError && typeof error.details === 'object' && error.details !== null
    ? (error.details as Record<string, unknown>)
    : {};

/** A refused upload in words (the web's texts), else the error code's text. */
export function uploadErrorMsg(error: unknown): {
  key: MessageKey;
  params?: Record<string, string>;
} {
  if (!(error instanceof ApiError)) return { key: 'errors.INTERNAL' };
  const details = detailsOf(error);
  const reason = UPLOAD_REASONS.find((candidate) => candidate === details.reason);
  if (reason === 'GENERAL_EXISTS') {
    const file = typeof details.currentFileName === 'string' ? details.currentFileName : '—';
    return { key: 'siteDrawings.upload.refused.GENERAL_EXISTS', params: { file } };
  }
  if (reason) return { key: `siteDrawings.upload.refused.${reason}` };
  return { key: `errors.${error.code}` };
}

export function assignErrorKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  const reason = ASSIGN_REASONS.find((candidate) => candidate === detailsOf(error).reason);
  return reason ? `siteDrawings.unassigned.refused.${reason}` : `errors.${error.code}`;
}

export function withdrawErrorKey(error: unknown): MessageKey {
  if (!(error instanceof ApiError)) return 'errors.INTERNAL';
  return detailsOf(error).reason === 'DRAWING_PUBLISHED'
    ? 'siteDrawings.withdraw.refused'
    : `errors.${error.code}`;
}
