import {
  AsBuiltEditDetailSchema,
  AsBuiltEditListResponseSchema,
  type AsBuiltEditDetail,
  AsBuiltEditSchema,
  type AsBuiltEdit,
  type AsBuiltEditListResponse,
} from '@ftth/shared';
import type { AuthApi } from '../../auth/api/api-client';
import { REVIEW_PAGE_SIZE } from './review-api';

export interface AsBuiltReviewApi {
  /** As-Built edits waiting for review, as the web's list gives them (ADR-030). */
  listPending(projectId: string, offset: number): Promise<AsBuiltEditListResponse>;
  /** The edit with its design and approved state, for the comparison drawing (ADR-074 part 1). */
  detail(projectId: string, editId: string): Promise<AsBuiltEditDetail>;
  approve(projectId: string, editId: string): Promise<AsBuiltEdit>;
  reject(projectId: string, editId: string, reason: string): Promise<AsBuiltEdit>;
}

/** ADR-073 step 3: the web's As-Built review routes, called from the phone (online only). */
export function createAsBuiltReviewApi(auth: Pick<AuthApi, 'call'>): AsBuiltReviewApi {
  const edits = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/asbuilt/edits`;
  const edit = (projectId: string, editId: string) =>
    `${edits(projectId)}/${encodeURIComponent(editId)}`;
  return {
    listPending: (projectId, offset) =>
      auth.call(
        `${edits(projectId)}?status=pending&limit=${REVIEW_PAGE_SIZE}&offset=${offset}`,
        AsBuiltEditListResponseSchema,
      ),
    detail: (projectId, editId) => auth.call(edit(projectId, editId), AsBuiltEditDetailSchema),
    approve: (projectId, editId) =>
      auth.call(`${edit(projectId, editId)}/approve`, AsBuiltEditSchema, {
        method: 'POST',
        body: {},
      }),
    reject: (projectId, editId, reason) =>
      auth.call(`${edit(projectId, editId)}/reject`, AsBuiltEditSchema, {
        method: 'POST',
        body: { reason: reason.trim() },
      }),
  };
}
