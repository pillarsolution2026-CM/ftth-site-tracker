import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CorrectReturnedLineRequest, ReviewLinesRequest } from '@ftth/shared';
import { materialsRootKey } from '@/features/installed-materials/api/keys';
import { listUpdates } from './updates-api';
import { correctReturnedLine, reviewLines } from './review-api';
import type { listQuery } from '../model/update-list-model';

export const updatesKey = (projectId: string) => ['execution-updates', projectId] as const;

export function useUpdates(
  projectId: string,
  query: ReturnType<typeof listQuery>,
  enabled: boolean,
) {
  return useQuery({
    retry: false,
    enabled,
    queryKey: [...updatesKey(projectId), query],
    queryFn: () => listUpdates(projectId, query),
    placeholderData: keepPreviousData,
  });
}

/** After any attempt (also a refused one) the list is re-read, so a stale decision shows fresh. */
function useRefreshUpdates(projectId: string) {
  const client = useQueryClient();
  // A works-line decision also changes the materials checks (cable vs blowing, patch cords).
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: updatesKey(projectId) }),
      client.invalidateQueries({ queryKey: materialsRootKey(projectId) }),
    ]);
}

export function useReviewLines(projectId: string) {
  const refresh = useRefreshUpdates(projectId);
  return useMutation({
    retry: false,
    mutationFn: (body: ReviewLinesRequest) => reviewLines(projectId, body),
    onSettled: refresh,
  });
}

export interface CorrectionVariables {
  updateId: string;
  lineNo: number;
  body: CorrectReturnedLineRequest;
}

export function useCorrectLine(projectId: string) {
  const refresh = useRefreshUpdates(projectId);
  return useMutation({
    retry: false,
    mutationFn: ({ updateId, lineNo, body }: CorrectionVariables) =>
      correctReturnedLine(projectId, updateId, lineNo, body),
    onSettled: refresh,
  });
}
