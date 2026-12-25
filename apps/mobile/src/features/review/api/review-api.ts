import {
  ReviewLinesResponseSchema,
  UpdateListResponseSchema,
  type LineDecisionInput,
  type ReviewLinesResponse,
  type UpdateListResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';
import { bytesToBase64 } from '../../../shared/crypto/vault';

/** technical: updates per page of the phone's review list (the API allows up to 100). */
export const REVIEW_PAGE_SIZE = 20;

export interface ReviewApi {
  /** Updates with at least one line waiting for review, newest first (ADR-063 QC inbox). */
  listPending(projectId: string, offset: number): Promise<UpdateListResponse>;
  /** One or many lines decided at once, all or nothing (ADR-063). */
  decide(
    projectId: string,
    decisions: LineDecisionInput[],
    confirmAboveWorkOrder: boolean,
  ): Promise<ReviewLinesResponse>;
  /**
   * ADR-092 (user test item 9): one stored photo of an update, as a `data:` address an image can
   * show (the photo needs the session, so it cannot be a plain address).
   */
  photo(projectId: string, photoId: string): Promise<string>;
}

/** ADR-073 step 2: the web's review routes, called from the phone (online only). */
export function createReviewApi(auth: Pick<AuthApi, 'call' | 'download'>): ReviewApi {
  const project = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;
  return {
    listPending: (projectId, offset) =>
      auth.call(
        `${project(projectId)}/execution-updates?lineStatus=pending&limit=${REVIEW_PAGE_SIZE}&offset=${offset}`,
        UpdateListResponseSchema,
      ),
    decide: (projectId, decisions, confirmAboveWorkOrder) =>
      auth.call(`${project(projectId)}/execution-review/decisions`, ReviewLinesResponseSchema, {
        method: 'POST',
        body: { decisions, confirmAboveWorkOrder },
      }),
    photo: async (projectId, photoId) => {
      const file = await auth.download(
        `${project(projectId)}/execution-updates/photos/${encodeURIComponent(photoId)}`,
      );
      return `data:${file.contentType};base64,${bytesToBase64(file.bytes)}`;
    },
  };
}
