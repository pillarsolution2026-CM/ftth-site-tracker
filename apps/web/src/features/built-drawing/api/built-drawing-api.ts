import {
  AsBuiltDrawingListResponseSchema,
  DrawingStateSourceSchema,
  type AsBuiltDrawingListResponse,
  type DrawingStateSource,
} from '@ftth/shared';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

const root = (projectId: string) => projectApiPath(projectId, '/asbuilt/drawings');

/** The project's published drawings (ADR-097), for the pickers. */
export function listBuiltDrawings(projectId: string): Promise<AsBuiltDrawingListResponse> {
  return bffJson(root(projectId), AsBuiltDrawingListResponseSchema);
}

/** What one drawing is made of: the design, the changes, the recorded work and the ticks. */
export function getDrawingState(projectId: string, drawingId: string): Promise<DrawingStateSource> {
  return bffJson(
    `${root(projectId)}/${encodeURIComponent(drawingId)}/state`,
    DrawingStateSourceSchema,
  );
}
