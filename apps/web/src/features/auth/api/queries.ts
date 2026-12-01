import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { LoginRequest } from '@ftth/shared';
import { fetchMe, login, logout } from './session-client';

export const meQueryKey = ['session', 'me'] as const;

/**
 * ADR-069: nothing a user loaded may be shown to the next person who signs in on this browser.
 * Fetches in flight are cancelled first so that an old answer cannot land after the clearing.
 */
export async function forgetSessionData(client: QueryClient): Promise<void> {
  await client.cancelQueries();
  client.removeQueries();
}

export function useMeQuery() {
  const client = useQueryClient();
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async () => {
      const me = await fetchMe();
      const previous = client.getQueryData<{ id: string }>(meQueryKey);
      if (previous && previous.id !== me.id) {
        // Another user behind the same cookies: whatever else is cached was loaded for the
        // previous one. Reset (not just remove) so mounted screens load their own data again.
        void client.resetQueries({ predicate: (query) => query.queryKey[0] !== meQueryKey[0] });
      }
      return me;
    },
    retry: false,
  });
}

export function useLoginMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) => login(body),
    // Before the caller navigates: the next screen starts from nothing.
    onSuccess: () => forgetSessionData(client),
  });
}

export function useLogoutMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSettled: () => forgetSessionData(client),
  });
}
