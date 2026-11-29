import {
  ReviewLinesResponseSchema,
  type CorrectReturnedLineRequest,
  type ReviewLinesRequest,
  type ReviewLinesResponse,
} from '@ftth/shared';
import { bffJson, bffVoid, projectApiPath } from '@/shared/api/bff-client';

/** ADR-063: one or many lines decided in one request (all or nothing). */
export function reviewLines(
  projectId: string,
  body: ReviewLinesRequest,
): Promise<ReviewLinesResponse> {
  return bffJson(
    projectApiPath(projectId, '/execution-review/decisions'),
    ReviewLinesResponseSchema,
    { method: 'POST', body },
  );
}

/**
 * ADR-063: the supervisor answers a returned line with the right quantity. The screen re-reads
 * the list afterwards, so the response body is not needed.
 */
export function correctReturnedLine(
  projectId: string,
  updateId: string,
  lineNo: number,
  body: CorrectReturnedLineRequest,
): Promise<void> {
  return bffVoid(
    projectApiPath(
      projectId,
      `/execution-updates/${encodeURIComponent(updateId)}/lines/${lineNo}/correction`,
    ),
    { method: 'PUT', body },
  );
}
