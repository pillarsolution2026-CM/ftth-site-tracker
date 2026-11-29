import { TakeoffResponseSchema, type TakeoffQuery, type TakeoffResponse } from '@ftth/shared';
import { toQueryString } from '@/features/cad-files/api/cad-api';
import { bffJson, projectApiPath } from '@/shared/api/bff-client';

export function getTakeoff(
  projectId: string,
  workOrderId: string,
  query: TakeoffQuery,
): Promise<TakeoffResponse> {
  const path = projectApiPath(projectId, `/work-orders/${encodeURIComponent(workOrderId)}/takeoff`);
  return bffJson(`${path}${toQueryString({ ...query })}`, TakeoffResponseSchema);
}
