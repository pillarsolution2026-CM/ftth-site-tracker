import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { MeResponse } from '@ftth/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/shared/i18n/locale-provider';
import type { OutboxStore } from '@/features/recording/model/outbox';
import { useSignOut } from './use-sign-out';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const fetchMe = vi.fn();
const logout = vi.fn();
vi.mock('../api/session-client', () => ({
  fetchMe: () => fetchMe(),
  login: vi.fn(),
  logout: () => logout(),
}));

let outbox: OutboxStore | null = null;
vi.mock('@/features/recording/model/outbox', () => ({ browserOutbox: () => outbox }));

const ME = { id: 'user-1', displayName: 'U' } as unknown as MeResponse;
const listForUser = vi.fn();

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <LocaleProvider locale="en">{children}</LocaleProvider>
    </QueryClientProvider>
  );
}

async function ready() {
  const hook = renderHook(() => useSignOut(), { wrapper });
  await waitFor(() => expect(fetchMe).toHaveBeenCalled());
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  return hook;
}

beforeEach(() => {
  replace.mockReset();
  logout.mockReset().mockResolvedValue(undefined);
  fetchMe.mockReset().mockResolvedValue(ME);
  listForUser.mockReset().mockResolvedValue([]);
  outbox = { listForUser } as unknown as OutboxStore;
});

describe('useSignOut (ADR-069)', () => {
  it('signs out at once when this user has nothing unsent', async () => {
    const { result } = await ready();
    await act(() => result.current.request());
    expect(listForUser).toHaveBeenCalledWith('user-1');
    expect(result.current.confirm).toBeNull();
    await waitFor(() => expect(logout).toHaveBeenCalled());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en/login'));
  });

  it('asks first when this user has unsent recordings, and does not sign out yet', async () => {
    listForUser.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    const { result } = await ready();
    await act(() => result.current.request());
    expect(result.current.confirm?.count).toBe(2);
    expect(logout).not.toHaveBeenCalled();
  });

  it('stays signed in on "stay", with the recordings untouched', async () => {
    listForUser.mockResolvedValue([{ id: 'a' }]);
    const { result } = await ready();
    await act(() => result.current.request());
    act(() => result.current.confirm?.onStay());
    expect(result.current.confirm).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  });

  it('signs out on "anyway" and never removes anything from the outbox', async () => {
    listForUser.mockResolvedValue([{ id: 'a' }]);
    const { result } = await ready();
    await act(() => result.current.request());
    act(() => result.current.confirm?.onAnyway());
    await waitFor(() => expect(logout).toHaveBeenCalled());
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en/login'));
    expect(Object.keys(outbox ?? {})).toEqual(['listForUser']);
  });

  it('does not block the sign-out when the browser has no outbox or it cannot be read', async () => {
    outbox = null;
    const first = await ready();
    await act(() => first.result.current.request());
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));

    logout.mockClear();
    outbox = { listForUser: () => Promise.reject(new Error('blocked')) } as unknown as OutboxStore;
    const second = await ready();
    await act(() => second.result.current.request());
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });
});
