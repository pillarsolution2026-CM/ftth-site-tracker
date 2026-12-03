import { ASBUILT_REVIEW_REFUSALS, type AsBuiltEdit, type AsBuiltReviewRefusal } from '@ftth/shared';
import { ApiError } from '../../auth/api/api-client';

/**
 * What the reviewer may do with a pending As-Built edit (ADR-030): never review one's own edit;
 * an edit drawn on a version that is no longer current (BASE_OUTDATED) can only be rejected.
 */
export function asBuiltReviewOptions(
  edit: Pick<AsBuiltEdit, 'userId' | 'flags'>,
  reviewerId: string,
): { approve: boolean; reject: boolean; self: boolean; stale: boolean } {
  const self = edit.userId.toLowerCase() === reviewerId.toLowerCase();
  const stale = edit.flags.includes('BASE_OUTDATED');
  return { approve: !self && !stale, reject: !self, self, stale };
}

/** The `details.reason` of a refused review (409 NOT_PENDING / STALE_BASE, 403 SELF_REVIEW). */
export function asBuiltRefusalOf(error: unknown): AsBuiltReviewRefusal | null {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 403)) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' &&
    (ASBUILT_REVIEW_REFUSALS as readonly string[]).includes(reason)
    ? (reason as AsBuiltReviewRefusal)
    : null;
}
