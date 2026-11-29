import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { TakeoffQuery } from '@ftth/shared';
import { getTakeoff } from './takeoff-api';

export const takeoffKey = (projectId: string, workOrderId: string) =>
  ['takeoff', projectId, workOrderId] as const;

export function useTakeoffQuery(
  projectId: string,
  workOrderId: string,
  query: TakeoffQuery,
  enabled: boolean,
) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: [...takeoffKey(projectId, workOrderId), query],
    queryFn: () => getTakeoff(projectId, workOrderId, query),
    placeholderData: keepPreviousData,
  });
}
