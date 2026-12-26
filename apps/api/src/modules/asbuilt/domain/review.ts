import {
  buildDrawingState,
  dataEditProblem,
  isDataKind,
  type AsBuiltEdit,
  type AsBuiltEditKind,
  type AsBuiltEditStatus,
  type AsBuiltReviewRefusal,
  type DrawingStateSource,
} from '@ftth/shared';

/** Which approved version an edit of this kind is drawn on (adds have none). */
export function versionAxisOf(kind: AsBuiltEditKind): 'geometry' | 'label' | 'data' | null {
  if (kind === 'move' || kind === 'reshape') return 'geometry';
  if (kind === 'label') return 'label';
  // ADR-097: cancel, restore, رينج and changed values share one version.
  return isDataKind(kind) ? 'data' : null;
}

export interface ApprovedVersions {
  geometryVersion: number;
  labelVersion: number;
  dataVersion: number;
}
export const NOTHING_APPROVED: ApprovedVersions = {
  geometryVersion: 0,
  labelVersion: 0,
  dataVersion: 0,
};

const versionOn = (axis: 'geometry' | 'label' | 'data', current: ApprovedVersions): number =>
  axis === 'geometry'
    ? current.geometryVersion
    : axis === 'label'
      ? current.labelVersion
      : current.dataVersion;

export interface ReviewFacts {
  status: AsBuiltEditStatus;
  kind: AsBuiltEditKind;
  baseVersion: number | null;
  /** The user who recorded the edit and the user reviewing it. */
  editorId: string;
  reviewerId: string;
  current: ApprovedVersions;
}

export type ReviewDecision =
  { ok: true; approvedVersion: number } | { ok: false; refusal: AsBuiltReviewRefusal };

/** True while the version the edit was drawn on is still the approved one (adds: always). */
export function isBaseCurrent(
  kind: AsBuiltEditKind,
  baseVersion: number | null,
  current: ApprovedVersions,
): boolean {
  const axis = versionAxisOf(kind);
  return axis === null || baseVersion === versionOn(axis, current);
}

/** The version recorded by `base_version`'s axis after approval: current + 1 (1 for an add). */
export function nextVersion(kind: AsBuiltEditKind, current: ApprovedVersions): number {
  const axis = versionAxisOf(kind);
  return axis === null ? 1 : versionOn(axis, current) + 1;
}

/**
 * Flags for the reviewer (ADR-030): BASE_OUTDATED when another edit of the same feature was
 * approved after the version this edit was drawn on. Never a rejection at record time.
 */
export function isBaseOutdated(
  kind: AsBuiltEditKind,
  baseVersion: number | null,
  current: ApprovedVersions,
): boolean {
  return !isBaseCurrent(kind, baseVersion, current);
}

/**
 * Review rules (phase-4 contracts). Nobody reviews an edit they recorded; only a pending edit
 * can be reviewed; an edit drawn on a version that is no longer current cannot be approved
 * (reject it, the supervisor redraws). Rejecting needs no base check.
 */
export function decideApproval(facts: ReviewFacts): ReviewDecision {
  if (facts.editorId === facts.reviewerId) return { ok: false, refusal: 'SELF_REVIEW' };
  if (facts.status !== 'pending') return { ok: false, refusal: 'NOT_PENDING' };
  if (!isBaseCurrent(facts.kind, facts.baseVersion, facts.current)) {
    return { ok: false, refusal: 'STALE_BASE' };
  }
  return { ok: true, approvedVersion: nextVersion(facts.kind, facts.current) };
}

export function decideRejection(
  facts: Pick<ReviewFacts, 'status' | 'editorId' | 'reviewerId'>,
): { ok: true } | { ok: false; refusal: AsBuiltReviewRefusal } {
  if (facts.editorId === facts.reviewerId) return { ok: false, refusal: 'SELF_REVIEW' };
  if (facts.status !== 'pending') return { ok: false, refusal: 'NOT_PENDING' };
  return { ok: true };
}

/**
 * ADR-097: a cancel or a «رينج» is judged again when it is approved, on the approved drawing and
 * everything recorded since: work may have arrived from another phone. What only another approved
 * change can explain (already cancelled, already a رينج) is the stale base it is.
 */
export function dataEditRefusal(
  source: DrawingStateSource,
  edit: Pick<AsBuiltEdit, 'featureId' | 'kind' | 'convertTo'>,
): AsBuiltReviewRefusal | null {
  if (!isDataKind(edit.kind)) return null;
  const state = buildDrawingState({ ...source, pending: [] });
  const problem = dataEditProblem(state, edit.featureId, {
    kind: edit.kind,
    convertTo: edit.convertTo,
  });
  if (problem === null) return null;
  return problem === 'ELEMENT_HAS_WORK' || problem === 'BOX_HAS_INSTALLATIONS'
    ? problem
    : 'STALE_BASE';
}
