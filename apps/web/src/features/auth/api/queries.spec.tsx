import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { MeResponse } from '@ftth/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLoginMutation, useLogoutMutation, useMeQuery } from './queries';

const fetchMe = vi.fn();
const login = vi.fn();
const logout = vi.fn();
vi.mock('./session-client', () => ({
  fetchMe: () => fetchMe(),
  login: (...args: unknown[]) => login(...args),
  logout: () => logout(),
}));

const ME_A = { id: 'a', displayName: 'A' } as unknown as MeResponse;
const ME_B = { id: 'b', displayName: 'B' } as unknown as MeResponse;

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const seed = () => client.setQueryData(['projects', 'p1', 'work-orders'], { items: ['private'] });
const seeded = () => client.getQueryData(['projects', 'p1', 'work-orders']);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetchMe.mockReset();
  login.mockReset();
  logout.mockReset();
});

describe('what the browser keeps across users (ADR-069)', () => {
  it('clears every cached query when the sign-out settles', async () => {
    logout.mockResolvedValue(undefined);
    seed();
    client.setQueryData(['session', 'me'], ME_A);
    const { result } = renderHook(() => useLogoutMutation(), { wrapper });
    await act(() => result.current.mutateAsync());
    expect(seeded()).toBeUndefined();
    expect(client.getQueryData(['session', 'me'])).toBeUndefined();
  });

  it('clears them also when the sign-out request failed', async () => {
    logout.mockRejectedValue(new Error('offline'));
    seed();
    const { result } = renderHook(() => useLogoutMutation(), { wrapper });
    await act(() => result.current.mutateAsync().catch(() => undefined));
    expect(seeded()).toBeUndefined();
  });

  it('clears them on a successful sign-in, before the caller navigates', async () => {
    login.mockResolvedValue(undefined);
    seed();
    const { result } = renderHook(() => useLoginMutation(), { wrapper });
    let seenByCaller: unknown = 'not called';
    await act(async () => {
      await result.current.mutateAsync(
        { email: 'a@b.test', password: 'secret-pass' },
        { onSuccess: () => (seenByCaller = seeded()) },
      );
    });
    expect(seenByCaller).toBeUndefined();
  });

  it('keeps the cache when the sign-in fails', async () => {
    login.mockRejectedValue(new Error('bad'));
    seed();
    const { result } = renderHook(() => useLoginMutation(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ email: 'a@b.test', password: 'x' }).catch(() => 0),
    );
    expect(seeded()).toBeDefined();
  });

  it('drops the data of the previous user when the signed-in user changes between fetches', async () => {
    fetchMe.mockResolvedValueOnce(ME_A);
    const { result } = renderHook(() => useMeQuery(), { wrapper });
    await waitFor(() => expect(result.current.data?.id).toBe('a'));
    seed();

    fetchMe.mockResolvedValueOnce(ME_B);
    await act(() => result.current.refetch());
    await waitFor(() => expect(result.current.data?.id).toBe('b'));
    expect(seeded()).toBeUndefined();
  });

  it('keeps the data when the same user is fetched again', async () => {
    fetchMe.mockResolvedValue(ME_A);
    const { result } = renderHook(() => useMeQuery(), { wrapper });
    await waitFor(() => expect(result.current.data?.id).toBe('a'));
    seed();
    await act(() => result.current.refetch());
    expect(seeded()).toBeDefined();
  });
});
